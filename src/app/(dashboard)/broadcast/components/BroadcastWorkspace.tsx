"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/Card";
import { Banner } from "@/components/ui/Banner";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Textarea } from "@/components/ui/Textarea";
import { Select } from "@/components/ui/Select";
import { Checkbox } from "@/components/ui/Checkbox";
import { RowAction } from "@/components/ui/RowAction";
import { MAX_BROADCAST_MESSAGE, SmsPreview, smsCounter } from "@/features/communication";
import { RECIPIENT_GROUPS, SIGNALS, type RecipientGroup, type SignalSource } from "@/features/communication";
import { useGeoCascade, type GeoField, type GeoLevel } from "@/features/assignments";
import { areaCodesOf, useGeoChildren, useUserAreaPreset, areaName } from "@/features/geo";
import { BROADCAST_EVIDENCE_MAX_FILES, broadcastToArea, broadcastToKebele, type BroadcastChannel } from "@/features/notifications";
import { formatFileSize, listFarmers } from "@/features/farmers";
import { EVIDENCE_ACCEPT, EVIDENCE_MAX_MB, evidenceProblem } from "@/features/visits";
import { useAuthStore } from "@/store/useAuthStore";
import { BroadcastList } from "./BroadcastList";

const SOURCES: SignalSource[] = ["Knowledge", "Emergency", "Weather", "Informational"];

// Region, Zone and Woreda are optional: the broadcast goes to the narrowest one picked, or to every DA when none is.
function GeoSelect({ field, label, level, hint, allLabel, onSelect, onRetry }: { field: GeoField; label: string; level: GeoLevel; hint?: string; allLabel: string; onSelect: (code: string) => void; onRetry: () => void }) {
  const id = `bc-${field}`;
  const failed = level.status === "error";
  const placeholder = level.status === "loading" ? "Loading…" : failed ? "Could not load" : allLabel;
  return (
    <FormField label={label} htmlFor={id} hint={level.error ?? hint} hintTone={failed ? "error" : "muted"}>
      <Select id={id} value={level.selected?.code ?? ""} disabled={level.status !== "ready"} onChange={(e) => onSelect(e.target.value)}>
        <option value="">{placeholder}</option>
        {level.options.map((o) => <option key={o.code} value={o.code}>{o.name}</option>)}
      </Select>
      {failed && <button type="button" onClick={onRetry} className="self-start text-[12.5px] font-medium text-brand-green hover:underline">Retry</button>}
    </FormField>
  );
}

// FR-10 / §4.4: Communications Officer crafts a message, picks audience + channels, dispatches.
// In-app (POST /notifications/broadcast → the DAs' bell) is for Development Agents only; SMS and
// Telegram can be picked for Development Agents and for farmers.
type OutsideChannel = Exclude<BroadcastChannel, "in_app">;
const OUTSIDE_CHANNELS: { id: OutsideChannel; label: string; detail: string }[] = [
  { id: "sms", label: "SMS", detail: "Direct phone text" },
  { id: "telegram", label: "Telegram", detail: "Bot announcement" },
];

export function BroadcastWorkspace() {
  const role = useAuthStore((s) => s.role);
  const canDispatch = role === "CommsOfficer" || role === "Admin" || role === "DA" || role === "Supervisor";
  // The levels GET /me gives are the user's own: shown read-only and sent as they are. The others are picked.
  const preset = useUserAreaPreset();
  const [kebeleInput, setKebeleInput] = useState("");
  const params = useSearchParams();
  const signal = SIGNALS.find((s) => s.id === params.get("signal"));

  const [title, setTitle] = useState(signal ? signal.title : "");
  // No source is chosen for the user: the field starts empty and Send waits for a pick. A broadcast written in
  // answer to a signal carries that signal's own source.
  const [source, setSource] = useState<SignalSource | "">(signal?.source ?? "");
  const [message, setMessage] = useState(signal ? signal.detail : "");
  // The audience is the narrowest level picked (or /me gives): a Kebele, a Woreda, a Zone, a Region, or every DA.
  const { geo, select, retry } = useGeoCascade({ region: preset.region?.code, zone: preset.zone?.code, woreda: preset.woreda?.code });
  // In-app, the only live channel, reaches Development Agents only, so that is the default for everyone until SMS / Telegram reach farmers.
  const [group, setGroup] = useState<RecipientGroup>("Development Agents");
  // In-app = the real notification-bell broadcast. Checked by default.
  const [inApp, setInApp] = useState(true);
  // SMS and Telegram can be picked for either recipient group.
  const [outside, setOutside] = useState<Record<OutsideChannel, boolean>>({ sms: false, telegram: false });
  // Evidence sent with the broadcast (optional): photos or PDFs, stored by the backend with the broadcast's record.
  const [files, setFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  // Each picked file is checked like a visit's evidence (type and size; the backend checks them again). One that
  // cannot go is named with its reason and left out; a file already picked is not added twice.
  const pickFiles = (e: ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    e.target.value = "";
    const next = [...files];
    const problems: string[] = [];
    for (const file of picked) {
      if (next.some((f) => f.name === file.name && f.size === file.size && f.lastModified === file.lastModified)) continue;
      const problem = evidenceProblem(file);
      if (problem) problems.push(`${file.name}: ${problem}`);
      else if (next.length >= BROADCAST_EVIDENCE_MAX_FILES) problems.push(`${file.name}: only ${BROADCAST_EVIDENCE_MAX_FILES} files can go with one broadcast.`);
      else next.push(file);
    }
    setFiles(next);
    setFileError(problems.length ? problems.join(" ") : null);
  };
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // After a send, bring its result into view: the Send button is far below the banner on a long form.
  const resultRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = resultRef.current;
    if (!el || (!notice && !error)) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    el.focus({ preventScroll: true });
  }, [notice, error]);
  const [sending, setSending] = useState(false);
  // A send to farmers is confirmed first, with how many it reaches: each gets an SMS, which cannot be taken back.
  // `total` is null while it is counted and "unknown" when the count could not be read.
  const [confirm, setConfirm] = useState<{ total: number | "unknown" | null } | null>(null);
  // Counts the sends of this visit: the sender's own list is read again after each one.
  const [sentCount, setSentCount] = useState(0);

  // Clear puts every field back to its start (DA-564): Title, Message, the picked Region (Zone and Woreda
  // under it are emptied with it), a DA's Kebele, Signal source (empty again) and the defaults of Recipients and In-app. A
  // Supervisor's own Woreda is fixed and stays.
  const clearForm = () => {
    setTitle("");
    setMessage("");
    setSource("");
    setGroup("Development Agents");
    setInApp(true);
    setOutside({ sms: false, telegram: false });
    setFiles([]);
    setFileError(null);
    setKebeleInput("");
    select("region", "");
    setNotice(null);
    setError(null);
  };

  const toDAs = group === "Development Agents";
  // In-app is the Development Agents' notification bell, so it cannot be chosen for farmers: off and locked then.
  const inAppOn = toDAs && inApp;
  // The channels as they are sent: In-app for Development Agents only; SMS and Telegram for either group.
  const channels: BroadcastChannel[] = [
    ...(inAppOn ? (["in_app"] as const) : []),
    ...OUTSIDE_CHANNELS.filter((c) => outside[c.id]).map((c) => c.id),
  ];
  // Each level as it is sent: the /me level, else the pick, else the code of the level below it that /me gives.
  const effRegion = preset.region?.code ?? geo.region.selected?.code ?? areaCodesOf(preset.zone?.code ?? preset.woreda?.code ?? preset.kebele?.code).region ?? "";
  const effZone = preset.zone?.code ?? geo.zone.selected?.code ?? areaCodesOf(preset.woreda?.code ?? preset.kebele?.code).zone ?? "";
  const effWoreda = preset.woreda?.code ?? geo.woreda.selected?.code ?? areaCodesOf(preset.kebele?.code).woreda ?? "";
  const kebeles = useGeoChildren("kebele", effWoreda ? [effWoreda] : []);
  // A picked Kebele counts only while it is among the Woreda's Kebeles.
  const effKebele = preset.kebele?.code ?? (kebeles?.some((k) => k.code === kebeleInput) ? kebeleInput : "");
  const regionName = preset.region?.name || geo.region.selected?.name || areaName(effRegion);
  const zoneName = preset.zone?.name || geo.zone.selected?.name || areaName(effZone);
  const woredaName = preset.woreda?.name || geo.woreda.selected?.name || areaName(effWoreda);
  const kebeleName = preset.kebele?.name || kebeles?.find((k) => k.code === effKebele)?.name || areaName(effKebele);
  const area = effKebele ? `${kebeleName} Kebele`
    : effWoreda ? `${woredaName} Woreda`
    : effZone ? `${zoneName} Zone`
    : effRegion ? `${regionName} Region`
    : "every Region";
  const areaLabel = area;

  const dispatch = async () => {
    setError(null);
    setNotice(null);
    if (!source || channels.length === 0) return;
    setSending(true);
    try {
      // The Recipients and Channels as the form holds them go with the send, so the record keeps both.
      const input = { title: title.trim(), body: message.trim(), href: "/notifications", source, recipientGroup: group, channels, files };
      const saved = effKebele
        ? await broadcastToKebele({ ...input, kebeleCode: effKebele })
        : await broadcastToArea({ ...input, region: effRegion || undefined, zone: effZone || undefined, woreda: effWoreda || undefined });
      // The backend has saved it. A DA's waits for the Supervisor; any other is delivered by the background jobs.
      setNotice(
        saved.approvalStatus === "Pending"
          ? "The broadcast is submitted for approval. Once your Supervisor approves it, send it from the list below."
          : toDAs
            ? `The message is queued. Development Agents in ${area} will receive it shortly.`
            : `The message is queued. Farmers in ${area} will receive it by SMS.`,
      );
      setTitle(""); setMessage("");
      setFiles([]);
      setFileError(null);
      setSentCount((n) => n + 1);
    } catch (err) {
      // ApiError.message already carries the backend's reason (e.g. "Woreda X is not in your scope", or no DA is posted there).
      setError(err instanceof Error ? err.message : "Could not send the broadcast. Try again.");
    } finally {
      setSending(false);
    }
  };

  // The recipients are the farmers My Farmers lists for the area: the same call, asked for its total.
  const confirmFarmers = async () => {
    setConfirm({ total: null });
    const codes = { region_code: effRegion, zone_code: effZone, woreda_code: effWoreda, kebele_code: effKebele };
    const filterBy = Object.fromEntries(Object.entries(codes).filter(([, code]) => code).map(([key, code]) => [key, { eq: code }]));
    const total = await listFarmers({ pageSize: 1, filterBy }).then((page) => page.total, () => "unknown" as const);
    setConfirm((open) => open && { total });
  };

  // Message: 5 characters at least, MAX_BROADCAST_MESSAGE at most (three SMS segments; DA-532).
  const messageLength = [...message.trim()].length;
  const messageTooLong = [...message].length > MAX_BROADCAST_MESSAGE;
  const canSend = canDispatch && Boolean(area) && !sending && channels.length > 0 && source !== "" && title.trim().length >= 3 && messageLength >= 5 && !messageTooLong;

  return (
    <>
      {/* The result of a send shows here, at the top; the page scrolls to it and moves focus onto it (DA-531). */}
      {(notice || error) && (
        <div ref={resultRef} tabIndex={-1} role={error ? "alert" : "status"} className="flex scroll-mt-4 flex-col gap-3 outline-none">
          {notice && <Banner tone="success" onDismiss={() => setNotice(null)}>{notice}</Banner>}
          {error && <Banner tone="error" onDismiss={() => setError(null)}>{error}</Banner>}
        </div>
      )}
      {signal && <Banner tone="info" title={`Crafting a response to signal ${signal.id}`}>{signal.title} — received {signal.receivedAt}.</Banner>}

      {/* Compose is for the roles that send; a reader (the Executive) sees the list only. */}
      {canDispatch && (
        <Card className="p-4 sm:p-6 shadow-card">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-line-soft pb-4">
            <div>
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-brand-green">
                  <svg className="h-4.5 w-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z" />
                  </svg>
                </div>
                <h2 className="text-[17px] font-bold tracking-tight text-ink">Compose</h2>
              </div>
              <p className="mt-1 text-[13px] text-ink-soft">
                Craft announcements for farmers and development agents with instant live handset preview.
              </p>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-[1fr_290px] xl:grid-cols-[1fr_310px]">
            <div className="flex flex-col gap-4">
              <FormField label="Signal source" htmlFor="bc-source" required hint="Weather appears only as a source feeding this engine.">
                <Select id="bc-source" value={source} onChange={(e) => setSource(e.target.value as SignalSource)}>
                  <option value="" disabled>Select signal source</option>
                  {SOURCES.map((s) => <option key={s}>{s}</option>)}
                </Select>
              </FormField>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {!preset.region && <GeoSelect field="region" label="Region" level={geo.region} allLabel="All regions" hint="Leave empty to reach every Region." onSelect={(code) => select("region", code)} onRetry={() => retry("region")} />}
                {!preset.zone && <GeoSelect field="zone" label="Zone" level={geo.zone} allLabel="All zones" onSelect={(code) => select("zone", code)} onRetry={() => retry("zone")} />}
                {!preset.woreda && <GeoSelect field="woreda" label="Woreda" level={geo.woreda} allLabel="All woredas" onSelect={(code) => select("woreda", code)} onRetry={() => retry("woreda")} />}
                {!preset.kebele && (
                  <FormField label="Kebele" htmlFor="bc-kebele" hint={!effWoreda ? "Pick a Woreda first." : kebeles === null ? "Loading…" : kebeles.length === 0 ? "No kebeles found." : "Leave empty to reach the whole Woreda."}>
                    <Select id="bc-kebele" value={effKebele} disabled={!effWoreda || !kebeles?.length} onChange={(e) => setKebeleInput(e.target.value)}>
                      <option value="">All kebeles</option>
                      {(kebeles ?? []).map((k) => <option key={k.code} value={k.code}>{k.name}</option>)}
                    </Select>
                  </FormField>
                )}
                <FormField label="Recipients" htmlFor="bc-group" required hint={`${toDAs ? "Development Agents" : "Farmers"} in ${areaLabel}${toDAs ? "" : ". In-app delivery reaches Development Agents only."}`}>
                  <Select id="bc-group" value={group} onChange={(e) => setGroup(e.target.value as RecipientGroup)}>
                    {RECIPIENT_GROUPS.map((g) => <option key={g} value={g}>{g === "Farmers" ? "All farmers" : "All Development Agents"}</option>)}
                  </Select>
                </FormField>
              </div>

              <FormField label="Title" htmlFor="bc-title" required hint="Shown as the notification heading (3 to 140 characters)." hintTone={title.trim().length > 0 && title.trim().length < 3 ? "error" : "muted"}>
                <Input id="bc-title" value={title} maxLength={140} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Fertiliser distribution starts Monday" />
              </FormField>

              <FormField
                label="Message"
                htmlFor="bc-message"
                required
                hint={messageTooLong ? `Shorten the message to ${MAX_BROADCAST_MESSAGE} characters or fewer · ${smsCounter(message, MAX_BROADCAST_MESSAGE)}` : `5 to ${MAX_BROADCAST_MESSAGE} characters · ${smsCounter(message, MAX_BROADCAST_MESSAGE)} · Amharic + English supported`}
                hintTone={messageTooLong || (messageLength > 0 && messageLength < 5) ? "error" : "muted"}
              >
                <Textarea id="bc-message" rows={5} value={message} maxLength={MAX_BROADCAST_MESSAGE} onChange={(e) => setMessage(e.target.value)} placeholder="Write the message farmers or DAs will receive…" />
              </FormField>

              {/* Mobile / Tablet inline preview right after message */}
              <div className="lg:hidden rounded-2xl border border-line bg-surface/50 p-4 shadow-xs">
                <div className="mb-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="relative flex h-2 w-2">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-brand-green opacity-75" />
                      <span className="relative inline-flex h-2 w-2 rounded-full bg-brand-green" />
                    </span>
                    <span className="text-[12.5px] font-semibold text-ink">Live SMS Preview</span>
                  </div>
                  <span className="text-[11px] font-medium text-muted">Farmer handset view</span>
                </div>
                <SmsPreview text={message} sender={source === "Knowledge" ? "OpenAgriNet" : area} />
              </div>

              {/* Channels */}
              <fieldset>
                <legend className="text-[14px] font-medium text-ink">
                  Channels<span className="ml-1 text-danger">*</span>
                </legend>
                <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <label
                    htmlFor="broadcast-channel-in-app"
                    title={toDAs ? undefined : "In-app reaches Development Agents only"}
                    className={cn(
                      "flex items-start gap-3 rounded-xl border p-3 transition-all",
                      !toDAs ? "cursor-not-allowed border-line/70 bg-slate-50/60 opacity-65"
                        : inApp ? "cursor-pointer border-brand-green/60 bg-emerald-50/40 shadow-xs"
                        : "cursor-pointer border-line bg-white hover:border-gray-300",
                    )}
                  >
                    <div className="pt-0.5">
                      <Checkbox id="broadcast-channel-in-app" checked={inAppOn} disabled={!toDAs} onChange={() => setInApp((v) => !v)} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className={cn("text-[13px] font-semibold", toDAs ? "text-ink" : "text-slate-500")}>In-app</span>
                        <span className="inline-flex items-center rounded-full bg-emerald-100 px-1.5 py-0.2 text-[10px] font-semibold text-emerald-800">
                          Live
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] leading-tight text-ink-soft">DA Notification Bell</p>
                    </div>
                  </label>

                  {OUTSIDE_CHANNELS.map((c) => {
                    const on = outside[c.id];
                    return (
                      <label
                        key={c.id}
                        htmlFor={`broadcast-channel-${c.id}`}
                        className={cn(
                          "flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-all",
                          on ? "border-brand-green/60 bg-emerald-50/40 shadow-xs" : "border-line bg-white hover:border-gray-300",
                        )}
                      >
                        <div className="pt-0.5">
                          <Checkbox id={`broadcast-channel-${c.id}`} checked={on} onChange={() => setOutside((v) => ({ ...v, [c.id]: !v[c.id] }))} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <span className="text-[13px] font-semibold text-ink">{c.label}</span>
                          <p className="mt-0.5 text-[11px] leading-tight text-ink-soft">{c.detail}</p>
                        </div>
                      </label>
                    );
                  })}
                </div>
                <p className="mt-1.5 text-[12px] text-muted">
                  {toDAs
                    ? "In-app delivers directly to the Development Agents' notification bell. SMS and Telegram can be added."
                    : "Farmers are reached by SMS or Telegram. In-app reaches Development Agents only, so it is off."}
                </p>
              </fieldset>

              {/* Evidence: optional files sent with the broadcast (multipart `files`). */}
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-[14px] font-medium text-ink">Evidence</span>
                  <span className="text-[12px] text-muted">{files.length} of {BROADCAST_EVIDENCE_MAX_FILES} files</span>
                </div>
                {files.length > 0 && (
                  <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-white">
                    {files.map((file, index) => (
                      <li key={`${file.name}:${file.size}:${file.lastModified}`} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                        <div className="min-w-0">
                          <p className="truncate text-[13.5px] font-medium text-ink">{file.name}</p>
                          <p className="mt-0.5 text-[12px] text-ink-soft">{formatFileSize(file.size)}</p>
                        </div>
                        <RowAction
                          tone="danger"
                          icon="remove"
                          disabled={sending}
                          onClick={() => {
                            setFiles((list) => list.filter((_, i) => i !== index));
                            setFileError(null);
                          }}
                        >
                          Remove
                        </RowAction>
                      </li>
                    ))}
                  </ul>
                )}
                <button
                  type="button"
                  disabled={sending || files.length >= BROADCAST_EVIDENCE_MAX_FILES}
                  onClick={() => fileInput.current?.click()}
                  className="w-fit rounded-lg border border-dashed border-gray-300 bg-surface-alt px-3.5 py-2 text-[13.5px] font-semibold text-ink-soft transition-colors hover:border-brand-green/50 hover:text-brand-green disabled:cursor-not-allowed disabled:opacity-50"
                >
                  + Add files
                </button>
                <input ref={fileInput} type="file" multiple accept={EVIDENCE_ACCEPT} className="hidden" aria-label="Evidence files" onChange={pickFiles} />
                {fileError && <p role="alert" className="text-[12.5px] text-danger">{fileError}</p>}
                <p className="text-[12px] text-muted">
                  Optional. JPG, PNG, WEBP or PDF, up to {EVIDENCE_MAX_MB} MB each.
                  {toDAs ? " Whoever can read the broadcast can open the files from the list below." : " Farmers get the SMS text only; the files stay with the broadcast in the list below."}
                </p>
              </div>

              {/* Actions Bar */}
              <div className="mt-2 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-3 border-t border-line-soft">
                <div className="min-h-[18px]">
                  {canDispatch && !canSend && !sending && (
                    <p className="text-[12.5px] text-muted text-center sm:text-left">
                      Complete every field marked <span className="text-danger font-medium">*</span> to enable Send.
                    </p>
                  )}
                </div>
                <div className="flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={clearForm}
                    className="h-10 flex-1 sm:flex-initial inline-flex items-center justify-center rounded-lg border border-line bg-white px-4 text-[14px] font-medium text-ink-soft hover:bg-slate-50 transition-colors shadow-2xs"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    disabled={!canSend}
                    onClick={toDAs ? dispatch : confirmFarmers}
                    className="h-10 flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 rounded-lg bg-brand-green px-5 text-[14px] font-semibold text-white shadow-sm hover:bg-brand-green-dark disabled:opacity-50 disabled:cursor-not-allowed transition-all"
                  >
                    {sending ? (
                      <>
                        <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                        <span>Sending…</span>
                      </>
                    ) : (
                      <>
                        <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                          <path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z" />
                        </svg>
                        <span>Send</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>

            {/* Desktop Live SMS Preview (Sticky on right) */}
            <div className="hidden lg:flex lg:flex-col lg:items-center">
              <div className="sticky top-6 w-full rounded-2xl border border-line bg-surface/40 p-4 shadow-sm backdrop-blur-xs">
                <div className="mb-3.5 flex items-center justify-between border-b border-line-soft pb-2.5">
                  <div className="flex items-center gap-2">
                    <span className="relative flex h-2 w-2">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-brand-green opacity-75" />
                      <span className="relative inline-flex h-2 w-2 rounded-full bg-brand-green" />
                    </span>
                    <span className="text-[12.5px] font-semibold text-ink">Live SMS Preview</span>
                  </div>
                  <span className="rounded-md bg-white border border-line-soft px-2 py-0.5 text-[10px] font-semibold text-slate-500 shadow-2xs">
                    Handset
                  </span>
                </div>
                <SmsPreview text={message} sender={source === "Knowledge" ? "OpenAgriNet" : area} />
              </div>
            </div>
          </div>
        </Card>
      )}

      {confirm && (
        <Modal
          isOpen
          onClose={() => setConfirm(null)}
          title="Send SMS to farmers?"
          footer={
            <>
              <Button variant="outline" onClick={() => setConfirm(null)}>Cancel</Button>
              <Button variant="brand" disabled={confirm.total === null || confirm.total === 0} onClick={() => { setConfirm(null); void dispatch(); }}>Send SMS</Button>
            </>
          }
        >
          <p className="text-[14px] leading-relaxed text-ink">
            {confirm.total === null ? "Counting the farmers…"
              : confirm.total === "unknown" ? `The farmers in ${area} could not be counted. Every one of them will get an SMS.`
              : confirm.total === 0 ? `There are no farmers in ${area}.`
              : `${confirm.total.toLocaleString("en-US")} farmer${confirm.total === 1 ? "" : "s"} in ${area} will get an SMS. It cannot be taken back.`}
          </p>
        </Modal>
      )}

      <BroadcastList refreshKey={sentCount} />
    </>
  );
}
