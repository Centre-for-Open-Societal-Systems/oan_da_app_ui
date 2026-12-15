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
import { Pill } from "@/components/ui/Pill";
import { useAuthStore } from "@/store/useAuthStore";
import { matchesQuery } from "@/lib/search";
import { useAreaFilter, useAreaNames, useGeoChildren } from "@/features/geo";
import { listBroadcasts, listSentBroadcasts, markNotificationRead, type SentBroadcast } from "@/features/notifications";
import type { AppNotification } from "@/components/layout/NotificationsPanel";

// One page of each at the API's maximum; the table searches and pages them client-side (see listBroadcasts).
const PAGE_MAX = 100;

const LEVEL_LABEL = { region: "Region", zone: "Zone", woreda: "Woreda", kebele: "Kebele" } as const;
const AREA_LEVELS = ["region", "zone", "woreda", "kebele"] as const;
const CHANNEL_LABEL = { in_app: "In-app", sms: "SMS", telegram: "Telegram" } as const;

/** One row of the list: a broadcast sent to the user, or one the user sent. */
type Row = { key: string; at: string; title: string; body: string | null; source: string | null } & (
  | { kind: "received"; item: AppNotification }
  | { kind: "sent"; item: SentBroadcast }
);

const statusOf = (r: Row) => (r.kind === "sent" ? "Sent" : r.item.read ? "Read" : "New");
const unread = (r: Row) => r.kind === "received" && !r.item.read;

function dateLabel(at: string): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return at;
  return d.toLocaleString("en-US", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
}

type Loaded = { key: string; received: AppNotification[]; sent: SentBroadcast[]; error: string | null };

/**
 * The broadcasts of the signed-in user in one list, newest first: those sent to them (GET /da-services/notifications,
 * kind "Broadcast") and, with `withSent`, those they sent (GET /da-services/notifications?sent=1). A sender is not a
 * recipient of their own broadcast, so the sent ones are read separately and shown here beside the received ones.
 * `refreshKey` changes after a send, so the new broadcast shows at once. A backend without the sent list gives none.
 */
export function ReceivedBroadcasts({ withSent = false, refreshKey = 0 }: { withSent?: boolean; refreshKey?: number }) {
  const hasSession = useAuthStore((s) => !!s.tokens);
  const [reload, setReload] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  // The broadcast opened from the list, shown in full in a modal (DA-570).
  const [opened, setOpened] = useState<Row | null>(null);
  const key = `${withSent}:${refreshKey}:${reload}`;

  useEffect(() => {
    if (!hasSession) return;
    let current = true;
    Promise.all([
      listBroadcasts({ limit: PAGE_MAX }),
      // The sent list is an addition: when it cannot be read, the received broadcasts still show.
      withSent ? listSentBroadcasts({ limit: PAGE_MAX }).catch(() => ({ items: [], supported: false })) : { items: [], supported: false },
    ])
      .then(([received, sent]) => current && setLoaded({ key, received: received.items, sent: sent.supported ? sent.items : [], error: null }))
      .catch((err: unknown) => current && setLoaded({ key, received: [], sent: [], error: err instanceof Error ? err.message : "Could not load broadcasts." }));
    return () => {
      current = false;
    };
  }, [key, withSent, hasSession]);

  const loading = loaded?.key !== key;
  const error = loaded?.error ?? null;
  const sent = loaded?.sent ?? [];
  const rows: Row[] = [
    ...(loaded?.received ?? []).map((n): Row => ({ kind: "received", item: n, key: `r:${n.id}`, at: n.at, title: n.title, body: n.body ?? null, source: n.source ?? null })),
    ...sent.map((b): Row => ({ kind: "sent", item: b, key: `s:${b.id}`, at: b.at, title: b.title, body: b.body ?? null, source: b.source ?? null })),
  ].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());

  const areaNames = useAreaNames(sent.flatMap((b) => [b.scopeValue, ...AREA_LEVELS.map((level) => b.area[level])]));
  // A Kebele code that does not carry its Woreda's code is named from the Kebeles of the broadcast's own Woreda.
  const kebeles = useGeoChildren("kebele", sent.flatMap((b) => (b.area.kebele && b.area.woreda ? [b.area.woreda] : [])));
  const nameOf = (code: string) => areaNames[code] ?? kebeles?.find((k) => k.code === code)?.name ?? code;
  // The area a sent broadcast went to, by name: "Haremaya Woreda", or every Region when it had no area.
  const areaOf = (b: SentBroadcast) => {
    if (b.scope === "all" || !b.scopeValue) return "Every Region";
    return `${nameOf(b.scopeValue)} ${LEVEL_LABEL[b.scope]}`;
  };
  // What a sent broadcast reached: "Abushura Kebele · 3 Development Agents".
  const reachOf = (b: SentBroadcast) => `${areaOf(b)} · ${b.recipients} Development Agent${b.recipients === 1 ? "" : "s"}`;

  // Advanced Filters are the location only, the same as on every list (useAreaFilter): Region, Zone, Woreda and Kebele
  // from the geo Master Data, each under what is chosen above it; a user with an area of their own gets the levels
  // below it. A broadcast is kept when the area it went to is among what is chosen at every level. A received
  // broadcast carries no area, so it shows only while no location is chosen.
  const area = useAreaFilter();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [query, setQuery] = useState("");
  const inArea = (r: Row) =>
    AREA_LEVELS.every((level) => {
      const chosen = area.applied[level];
      if (chosen.size === 0) return true;
      const code = r.kind === "sent" ? r.item.area[level] : null;
      return !!code && chosen.has(code);
    });
  const shown = rows.filter((r) => inArea(r) && matchesQuery(query, r.title, r.body, r.source, r.kind === "sent" ? areaOf(r.item) : null));
  const list = { shown, narrowed: shown.length !== rows.length };

  // Open the broadcast itself, in full; a received one is marked read (DA-570). Its href is the general Notifications
  // page, so it is not followed: that page does not show this broadcast. The badge/count self-corrects if the read call fails.
  const open = (r: Row) => {
    if (r.kind === "sent" || r.item.read) return setOpened(r);
    const id = r.item.id;
    setLoaded((prev) => (prev ? { ...prev, received: prev.received.map((n) => (n.id === id ? { ...n, read: true } : n)) } : prev));
    markNotificationRead(id).catch(() => { });
    setOpened({ ...r, item: { ...r.item, read: true } });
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
            {r.kind === "sent" && <span className="mt-0.5 block text-[12px] text-muted">To {reachOf(r.item)}</span>}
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
      cell: (r) => <Pill tone={r.kind === "sent" ? "blue" : unread(r) ? "green" : "slate"}>{statusOf(r)}</Pill>,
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
            <h2 className="text-[16px] font-bold text-ink">{withSent ? "Broadcasts" : "Received broadcasts"}</h2>
          </div>
          <p className="mt-0.5 text-[12.5px] text-ink-soft">
            {withSent
              ? "Broadcasts you sent and broadcasts sent to you, newest first. Select one to read it in full."
              : "Broadcasts sent to you, newest first. Select one to open it and mark it read."}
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
        rowKey={(r) => r.key}
        state={loading ? "loading" : error ? "error" : "ready"}
        onRetry={() => setReload((n) => n + 1)}
        onRowClick={open}
        rowClassName={(r) => cn("cursor-pointer transition-colors", unread(r) ? "bg-emerald-50/25 hover:bg-emerald-50/45" : "hover:bg-slate-50/80")}
        minWidth="760px"
        emptyTitle={rows.length === 0 ? "No broadcasts yet" : "No broadcasts match the search or filters"}
        emptyHint={rows.length === 0 ? (withSent ? "Broadcasts you send or receive will appear here." : "Broadcasts sent to you will appear here.") : "Clear a filter or try a different search."}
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
          onClose={() => setOpened(null)}
          title={opened.title}
          subtitle={(opened.kind === "sent"
            ? [
                `Sent ${dateLabel(opened.at)}`,
                reachOf(opened.item),
                opened.item.recipientGroup,
                opened.item.channels.map((c) => CHANNEL_LABEL[c]).join(", "),
                opened.source,
              ]
            : [`Received ${dateLabel(opened.at)}`, opened.source]
          ).filter(Boolean).join(" · ")}
          footer={<Button variant="brand" onClick={() => setOpened(null)}>Close</Button>}
        >
          <p className="whitespace-pre-line text-[14px] leading-relaxed text-ink [overflow-wrap:anywhere]">{opened.body || "No message."}</p>
        </Modal>
      )}
    </Card>
  );
}
