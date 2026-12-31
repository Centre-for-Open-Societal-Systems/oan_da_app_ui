"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useAreaText } from "@/features/geo";
import { caseFromApi, fetchGrievance, fetchGrievanceTimeline, ticketUnavailable } from "../api";
import { buildCase } from "../data";
import type { Grievance } from "../types";
import { GrievanceEvidenceList } from "./GrievanceEvidenceList";
import { GrievanceStatusPill } from "./GrievancePills";
import { GrievanceTimeline } from "./GrievanceTimeline";
import { GrievanceVoiceNotes } from "./GrievanceVoiceNotes";

interface GrievanceDetailModalProps {
  grievance: Grievance;
  onClose: () => void;
  /** Opens another ticket in this view: the original of a duplicate. Without it the number is plain text. */
  onOpenTicket?: (ticketId: string) => void;
  /** The ticket this one was opened from (the duplicate): shown as a way back. */
  backTo?: string;
  onBack?: () => void;
}

export function GrievanceDetailModal({ grievance, onClose, onOpenTicket, backTo, onBack }: GrievanceDetailModalProps) {
  // API tickets start from the table row and fill in from GET /grievances/{id} and its timeline; sample rows use the sample case.
  const [data, setData] = useState(() => (grievance.fromApi ? caseFromApi(grievance) : buildCase(grievance)));
  const [loadError, setLoadError] = useState<string | null>(null);
  // Set when the ticket cannot be read at all (outside the caller's area, or gone): only that is said, nothing else is loaded.
  const [unavailable, setUnavailable] = useState<string | null>(null);
  // A ticket opened by its number alone (the original of a duplicate) has nothing to show until its detail is read,
  // and its voice notes and evidence are asked for only once it is known to be readable.
  const byNumber = !!grievance.fromApi && !grievance.status;
  const [loaded, setLoaded] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setMounted(true), 0);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!grievance.fromApi) return;
    let current = true;
    Promise.all([fetchGrievance(grievance.ticketId), fetchGrievanceTimeline(grievance.ticketId).catch(() => [])])
      .then(([detail, timeline]) => {
        if (!current) return;
        setData(caseFromApi(grievance, detail, timeline));
        setLoaded(true);
      })
      .catch((err: unknown) => {
        if (!current) return;
        const why = ticketUnavailable(err);
        if (why) setUnavailable(why);
        else setLoadError(err instanceof Error ? err.message : "Could not load this grievance.");
      });
    return () => {
      current = false;
    };
  }, [grievance]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  // The ticket as the case reads it: the table row, completed from the detail (a ticket opened by number has only that).
  const shown = data.grievance;
  // The location may come as geo codes: it is shown by name.
  const areaText = useAreaText([shown.location, shown.woreda, shown.region]);

  if (!mounted) return null;

  const location = areaText(shown.location) || [areaText(shown.woreda), areaText(shown.region)].filter(Boolean).join(", ");
  const original = shown.duplicateOf;
  const slaDue = data.sla.dueOn;
  const summary: { label: string; value: React.ReactNode }[] = [
    { label: "Ticket ID", value: grievance.ticketId },
    { label: "Submitted on", value: <span className="whitespace-nowrap">{data.grievance.submittedAt}</span> },
    { label: "Category", value: shown.category || "—" },
    ...(data.submitter.name && data.submitter.name !== "—" ? [{ label: "Submitted by", value: data.submitter.name }] : []),
    ...(location ? [{ label: "Location", value: location }] : []),
    ...(slaDue && slaDue !== "—" ? [{ label: "SLA due", value: slaDue }] : []),
    { label: "Status", value: shown.status ? <GrievanceStatusPill status={shown.status} className="px-2.5 py-0.5" /> : "—" },
    ...(original
      ? [{
          label: "Duplicate of",
          value: onOpenTicket ? (
            <button type="button" onClick={() => onOpenTicket(original)} className="font-semibold text-brand-green underline underline-offset-2 hover:text-brand-green-dark cursor-pointer">
              {original}
            </button>
          ) : original,
        }]
      : []),
  ];

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-ink/40 p-3 backdrop-blur-[2px] sm:p-6"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {/* Fits the screen: the header stays put and the body (summary, timeline, evidence) scrolls. */}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="grievance-title"
        className="flex max-h-[calc(100dvh-1.5rem)] w-full min-w-0 max-w-[820px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl sm:max-h-[calc(100dvh-3rem)]"
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-4 py-4 sm:gap-4 sm:px-6">
          <div className="min-w-0">
            {backTo && onBack && (
              <button type="button" onClick={onBack} className="mb-2 inline-flex items-center gap-1.5 text-[13px] font-semibold text-brand-green hover:text-brand-green-dark cursor-pointer">
                <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden={true}>
                  <path d="M15 18l-6-6 6-6" />
                </svg>
                <span>Back to</span>
                <span>{backTo}</span>
              </button>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] font-medium text-slate-600">{grievance.ticketId}</span>
            </div>
            <h2 id="grievance-title" className="mt-2 text-[17px] font-semibold text-ink">{unavailable || (byNumber && !loaded) ? grievance.ticketId : shown.title}</h2>
            {loadError && <p className="mt-1 text-[13px] text-danger">{loadError}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="group mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-200/80 bg-slate-100 text-slate-500 transition-all duration-200 hover:scale-105 hover:border-red-400 hover:bg-red-50 hover:text-red-600 active:scale-95 cursor-pointer shadow-2xs hover:shadow-xs"
          >
            <svg className="h-3.5 w-3.5 transition-transform duration-300 ease-in-out group-hover:rotate-90" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        {unavailable ? (
          <div className="px-4 py-6 sm:px-6">
            <p role="alert" className="rounded-xl border border-warning-border bg-warning-wash px-4 py-3 text-[14px] font-medium text-ink">{unavailable}</p>
          </div>
        ) : byNumber && !loaded ? (
          <p className="px-4 py-6 text-[14px] text-slate-500 sm:px-6">{loadError ? "" : "Loading…"}</p>
        ) : (
        <div className="green-scrollbar flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-3 py-4 sm:px-6 sm:py-5">
          <dl className="grid grid-cols-[110px_minmax(0,1fr)] items-center gap-x-4 gap-y-3 rounded-xl bg-surface px-5 py-4 text-[14px] sm:grid-cols-[130px_minmax(0,1fr)]">
            {summary.map((row) => (
              <div key={row.label} className="contents">
                <dt className="text-slate-500">{row.label}:</dt>
                <dd className="min-w-0 font-medium text-ink">{row.value}</dd>
              </div>
            ))}
          </dl>

          <GrievanceTimeline messages={data.thread} status={shown.status} submissionExtra={grievance.fromApi ? <GrievanceVoiceNotes ticketId={grievance.ticketId} /> : undefined} />

          {/* Sample rows are not on the Grievance Service, so they have no evidence to read. */}
          {grievance.fromApi && <GrievanceEvidenceList ticketId={grievance.ticketId} />}
        </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
