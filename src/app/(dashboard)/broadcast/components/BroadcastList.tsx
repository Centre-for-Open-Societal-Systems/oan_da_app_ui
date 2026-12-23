"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { SearchInput } from "@/components/ui/SearchInput";
import { AdvancedFiltersButton } from "@/components/ui/AdvancedFiltersButton";
import { AdvancedFiltersDrawer } from "@/components/ui/AdvancedFiltersDrawer";
import { Banner } from "@/components/ui/Banner";
import { Pill, type PillTone } from "@/components/ui/Pill";
import { RowAction } from "@/components/ui/RowAction";
import { useDocumentViewer } from "@/components/ui/DocumentViewer";
import { useAuthStore } from "@/store/useAuthStore";
import { matchesQuery } from "@/lib/search";
import { useAreaFilter, useAreaNames, useGeoChildren } from "@/features/geo";
import { broadcastApprovalLabel, broadcastEvent, fetchBroadcastDocument, listBroadcastRecords, listBroadcasts, markNotificationRead, sendApprovedBroadcast, type BroadcastEvidence, type BroadcastRecord } from "@/features/notifications";
import type { AppNotification } from "@/components/layout/NotificationsPanel";

// One page at the API's maximum; the table searches and pages it client-side.
const PAGE_MAX = 100;

const LEVEL_LABEL = { region: "Region", zone: "Zone", woreda: "Woreda", kebele: "Kebele" } as const;
const AREA_LEVELS = ["region", "zone", "woreda", "kebele"] as const;
const CHANNEL_LABEL = { in_app: "In-app", sms: "SMS", telegram: "Telegram" } as const;

/** One broadcast of the list, with the user's own notification of it when they received it. */
type Row = BroadcastRecord & { notification: AppNotification | null };

// The sender sees how far the delivery is: Queued, Sending or Failed, and Sent once it is completed.
const sentStatus = (r: Row) => (!r.deliveryStatus || r.deliveryStatus === "Completed" ? "Sent" : r.deliveryStatus);
// One that has not gone out says where it stands first: Pending approval, Rejected or Ready to send.
const statusOf = (r: Row) => broadcastApprovalLabel(r) ?? (r.sentByMe ? sentStatus(r) : !r.notification ? null : r.notification.read ? "Read" : "New");
const unread = (r: Row) => statusOf(r) === "New";
const STATUS_TONE: Record<string, PillTone> = { Failed: "red", Rejected: "red", "Pending approval": "amber", "Ready to send": "purple", New: "green", Read: "slate" };
const toneOf = (r: Row): PillTone => STATUS_TONE[statusOf(r) ?? ""] ?? (r.sentByMe ? "blue" : "slate");
// A broadcast of the user's own is "Sent" only once it went out; before that it is only created.
const whenLabel = (r: Row) => (broadcastApprovalLabel(r) ? "Created" : r.sentByMe ? "Sent" : "Received");

function dateLabel(at: string): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return at;
  return d.toLocaleString("en-US", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
}

type Loaded = { key: string; rows: Row[]; error: string | null };

/**
 * The broadcasts of the signed-in user's area in one list, newest first (GET /da-services/broadcasts), whoever sent
 * them. New / Read comes from the user's own notification of the broadcast; one they sent shows how far its delivery is, and one that
 * did not reach their bell has no status. `refreshKey` changes after a send, so the new broadcast shows at once.
 */
export function BroadcastList({ refreshKey = 0 }: { refreshKey?: number }) {
  const hasSession = useAuthStore((s) => !!s.tokens);
  const [reload, setReload] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  // The broadcast opened from the list, shown in full in a modal (DA-570).
  const [opened, setOpened] = useState<Row | null>(null);
  // A file of the opened broadcast is shown on this page; its link is asked for on every View (it is short-lived).
  const { showLink, viewer } = useDocumentViewer();
  const [viewError, setViewError] = useState<string | null>(null);
  const viewEvidence = async (file: BroadcastEvidence) => {
    setViewError(null);
    try {
      const { url } = await fetchBroadcastDocument(file.documentId);
      showLink(url, file.fileName || "Evidence");
    } catch (err) {
      setViewError(err instanceof Error ? err.message : "Could not open the file. Try again.");
    }
  };
  // Send of an approved broadcast, from its dialog: asked once more first, since it cannot be taken back.
  const [confirmSend, setConfirmSend] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sendNotice, setSendNotice] = useState<string | null>(null);
  const send = async (r: Row) => {
    setSendError(null);
    setSending(true);
    try {
      const sent = await sendApprovedBroadcast(r.broadcastId);
      const patch = { approvalStatus: sent.approvalStatus ?? r.approvalStatus, deliveryStatus: sent.deliveryStatus ?? ("Queued" as const), canSend: false, recipients: sent.recipients || r.recipients };
      setLoaded((prev) => (prev ? { ...prev, rows: prev.rows.map((b) => (b.id === r.id ? { ...b, ...patch } : b)) } : prev));
      setOpened((prev) => (prev?.id === r.id ? { ...prev, ...patch } : prev));
      setSendNotice(r.recipientGroup === "Farmers" ? "The broadcast is queued. The farmers will receive it by SMS." : "The broadcast is queued. The Development Agents will receive it shortly.");
    } catch (err) {
      // The backend's reason: not approved yet, already sent, or not this user's to send.
      setSendError(err instanceof Error && err.message ? err.message : "Could not send the broadcast. Try again.");
    } finally {
      setSending(false);
      setConfirmSend(false);
    }
  };
  const close = () => {
    if (sending) return;
    setOpened(null);
  };
  const key = `${refreshKey}:${reload}`;

  useEffect(() => {
    if (!hasSession) return;
    let current = true;
    Promise.all([
      listBroadcastRecords({ limit: PAGE_MAX }),
      // Only the New / Read status: when it cannot be read, the broadcasts still show.
      listBroadcasts({ limit: PAGE_MAX }).then((b) => b.items, () => []),
    ])
      .then(([{ items }, received]) => {
        if (!current) return;
        const byEvent = new Map(received.map((n) => [n.event, n]));
        setLoaded({ key, rows: items.map((b) => ({ ...b, notification: byEvent.get(broadcastEvent(b)) ?? null })), error: null });
      })
      .catch((err: unknown) => current && setLoaded({ key, rows: [], error: err instanceof Error ? err.message : "Could not load broadcasts." }));
    return () => {
      current = false;
    };
  }, [key, hasSession]);

  const loading = loaded?.key !== key;
  const error = loaded?.error ?? null;
  const rows = loaded?.rows ?? [];

  const areaNames = useAreaNames(rows.flatMap((b) => [b.scopeValue, ...AREA_LEVELS.map((level) => b.area[level])]));
  // A Kebele code that does not carry its Woreda's code is named from the Kebeles of the broadcast's own Woreda.
  const kebeles = useGeoChildren("kebele", rows.flatMap((b) => (b.area.kebele && b.area.woreda ? [b.area.woreda] : [])));
  // The Woreda's own Kebele list first: the shared lookup reads "Data Not Found" for a Kebele code it cannot place.
  const nameOf = (code: string) => kebeles?.find((k) => k.code === code)?.name ?? areaNames[code] ?? code;
  // The area a broadcast went to, by name: "Haremaya Woreda", or every Region when it had no area.
  const areaOf = (b: BroadcastRecord) => {
    if (b.scope === "all" || !b.scopeValue) return "Every Region";
    return `${nameOf(b.scopeValue)} ${LEVEL_LABEL[b.scope]}`;
  };
  // What a broadcast reached: "Abushura Kebele · 3 Development Agents", or "Misha Woreda · 50 Farmers". Farmers are
  // counted in the background, so until then there is no number: "Misha Woreda · Farmers".
  const reachOf = (b: BroadcastRecord) => {
    const farmers = b.recipientGroup === "Farmers";
    if (farmers && !b.recipients && b.deliveryStatus !== "Completed") return `${areaOf(b)} · Farmers`;
    return `${areaOf(b)} · ${b.recipients} ${farmers ? "Farmer" : "Development Agent"}${b.recipients === 1 ? "" : "s"}`;
  };

  // Advanced Filters are the location only, the same as on every list (useAreaFilter): Region, Zone, Woreda and Kebele
  // from the geo Master Data, each under what is chosen above it; a user with an area of their own gets the levels
  // below it. A broadcast is kept when the area it went to is among what is chosen at every level.
  const area = useAreaFilter();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [query, setQuery] = useState("");
  const inArea = (r: Row) =>
    AREA_LEVELS.every((level) => {
      const chosen = area.applied[level];
      if (chosen.size === 0) return true;
      const code = r.area[level];
      return !!code && chosen.has(code);
    });
  const shown = rows.filter((r) => inArea(r) && matchesQuery(query, r.title, r.body, r.source, areaOf(r)));
  const list = { shown, narrowed: shown.length !== rows.length };

  // Open the broadcast itself, in full; a new one is marked read (DA-570). The badge/count self-corrects if the read call fails.
  const open = (r: Row) => {
    setOpened(r);
    setViewError(null);
    setConfirmSend(false);
    setSendError(null);
    setSendNotice(null);
    const notification = r.notification;
    if (!notification || notification.read) return;
    setLoaded((prev) => (prev ? { ...prev, rows: prev.rows.map((b) => (b.id === r.id ? { ...b, notification: { ...notification, read: true } } : b)) } : prev));
    markNotificationRead(notification.id).catch(() => { });
  };

  const columns: Column<Row>[] = [
    {
      key: "sno",
      header: "S.No.",
      align: "center",
      className: "w-16 min-w-[64px] whitespace-nowrap",
      cell: (r) => <span className="text-[13px] font-medium text-muted">{list.shown.indexOf(r) + 1}</span>,
    },
    {
      key: "title",
      header: "Broadcast",
      className: "w-[28%] min-w-[200px]",
      cell: (r) => (
        <div className="flex items-center gap-2.5">
          {unread(r) ? (
            <span className="relative flex h-2.5 w-2.5 shrink-0" aria-label="Unread">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-brand-green opacity-75" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-brand-green" />
            </span>
          ) : (
            <span className="h-2 w-2 shrink-0 rounded-full bg-slate-300" aria-hidden />
          )}
          <div className="min-w-0">
            <span className={cn("block text-[14px] leading-snug", unread(r) ? "font-semibold text-ink" : "font-normal text-slate-700")}>{r.title}</span>
            <span className="mt-0.5 block text-[12px] text-muted">
              To {reachOf(r)}
              {r.evidence.length > 0 && ` · ${r.evidence.length} file${r.evidence.length === 1 ? "" : "s"}`}
            </span>
          </div>
        </div>
      ),
    },
    {
      key: "body",
      header: "Message",
      className: "w-[40%] min-w-[240px]",
      cell: (r) => <span className="line-clamp-2 block text-[13px] leading-relaxed text-ink-soft">{r.body || "—"}</span>,
    },
    {
      key: "status",
      header: "Status",
      className: "w-[12%] min-w-[90px]",
      cell: (r) => (statusOf(r) ? <Pill tone={toneOf(r)}>{statusOf(r)}</Pill> : <span className="text-muted">—</span>),
    },
    {
      key: "at",
      header: "Date",
      className: "w-[16%] min-w-[150px]",
      cell: (r) => <span className="whitespace-nowrap text-[13px] text-muted">{dateLabel(r.at)}</span>,
    },
  ];

  return (
    <Card className="overflow-hidden p-0 shadow-card">
      <div className="flex flex-col gap-3 px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 py-0.5">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-50 text-brand-green">
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 100-6 3 3 0 000 6z" />
              </svg>
            </div>
            <h2 className="text-[16px] font-bold text-ink">Broadcasts</h2>
          </div>
          <p className="mt-0.5 text-[12.5px] text-ink-soft">
            Broadcasts of your area, newest first. Select one to read it in full.
          </p>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center lg:justify-end">
          {list.narrowed && <span className="whitespace-nowrap text-[12.5px] text-muted">{list.shown.length} of {rows.length} broadcasts</span>}
          <SearchInput value={query} onChange={setQuery} placeholder="Search broadcasts by title or message…" />
          {area.levels.length > 0 && (
            <AdvancedFiltersButton
              activeCount={area.activeCount}
              onClick={() => {
                area.openDrawer();
                setFiltersOpen(true);
              }}
            />
          )}
        </div>
      </div>
      <DataTable
        itemLabel="broadcasts"
        columns={columns}
        rows={list.shown}
        rowKey={(r) => r.id}
        state={loading ? "loading" : error ? "error" : "ready"}
        onRetry={() => setReload((n) => n + 1)}
        onRowClick={open}
        rowClassName={(r) => cn("cursor-pointer transition-colors", unread(r) ? "bg-emerald-50/25 hover:bg-emerald-50/45" : "hover:bg-slate-50/80")}
        minWidth="760px"
        emptyTitle={rows.length === 0 ? "No broadcasts yet" : "No broadcasts match the search or filters"}
        emptyHint={rows.length === 0 ? "Broadcasts of your area will appear here." : "Clear a filter or try a different search."}
      />
      <AdvancedFiltersDrawer
        isOpen={filtersOpen}
        onClose={() => {
          setFiltersOpen(false);
          area.closeDrawer();
        }}
        fields={area.fields}
        filters={area.applied}
        showDateRange={false}
        {...area.drawer}
        onApply={(next) => area.applyFrom(next)}
      />
      {opened && (
        <Modal
          isOpen
          onClose={close}
          title={opened.title}
          subtitle={[
            `${whenLabel(opened)} ${dateLabel(opened.at)}`,
            reachOf(opened),
            opened.recipientGroup,
            opened.channels.map((c) => CHANNEL_LABEL[c]).join(", "),
            opened.source,
          ].filter(Boolean).join(" · ")}
          footer={
            !opened.canSend ? (
              <Button variant="brand" onClick={close}>Close</Button>
            ) : confirmSend ? (
              <>
                <span className="mr-auto text-[13px] text-ink-soft">Send it to {reachOf(opened)}? It cannot be taken back.</span>
                <Button variant="outline" disabled={sending} onClick={() => setConfirmSend(false)}>Cancel</Button>
                <Button variant="brand" disabled={sending} onClick={() => void send(opened)}>{sending ? "Sending…" : "Send now"}</Button>
              </>
            ) : (
              <>
                <Button variant="outline" onClick={close}>Close</Button>
                <Button variant="brand" onClick={() => setConfirmSend(true)}>Send broadcast</Button>
              </>
            )
          }
        >
          {sendNotice && <Banner tone="success" className="mb-3">{sendNotice}</Banner>}
          {sendError && <Banner tone="error" title="Broadcast not sent" className="mb-3">{sendError}</Banner>}
          {!sendNotice && broadcastApprovalLabel(opened) === "Pending approval" && (
            <Banner tone="warning" title="Pending approval" className="mb-3">
              {opened.sentByMe ? "Your Supervisor has to approve it. Once approved, you can send it from here." : "A Supervisor approves or rejects it in Approvals. It is sent only after that."}
            </Banner>
          )}
          {broadcastApprovalLabel(opened) === "Rejected" && (
            <Banner tone="error" title="Rejected" className="mb-3">The Supervisor rejected this broadcast. It is not sent.</Banner>
          )}
          {!sendError && broadcastApprovalLabel(opened) === "Ready to send" && (
            <Banner tone="info" title="Approved, not sent yet" className="mb-3">It reaches {reachOf(opened)} once it is sent.</Banner>
          )}
          <p className="whitespace-pre-line text-[14px] leading-relaxed text-ink [overflow-wrap:anywhere]">{opened.body || "No message."}</p>
          {opened.evidence.length > 0 && (
            <div className="mt-4 border-t border-line-soft pt-3">
              <h3 className="text-[13px] font-semibold text-ink">Evidence</h3>
              {viewError && <p role="alert" className="mt-1 text-[12.5px] text-danger">{viewError}</p>}
              <ul className="mt-2 divide-y divide-line overflow-hidden rounded-lg border border-line bg-white">
                {opened.evidence.map((file) => (
                  <li key={file.documentId} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                    <span className="min-w-0 break-words text-[13.5px] font-medium text-ink">{file.fileName || "File"}</span>
                    <RowAction icon="view" onClick={() => void viewEvidence(file)}>
                      View
                    </RowAction>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Modal>
      )}
      {viewer}
    </Card>
  );
}
