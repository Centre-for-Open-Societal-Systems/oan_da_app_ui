"use client";

import { Fragment, useState } from "react";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/Card";
import { useDocumentViewer } from "@/components/ui/DocumentViewer";
import { Pill } from "@/components/ui/Pill";
import { Button } from "@/components/ui/Button";
import { FormField } from "@/components/ui/FormField";
import { Textarea } from "@/components/ui/Textarea";
import { APPROVAL_REQUEST_TONE, type ApprovalRequest } from "@/features/agents";
import { isOpen, type ChangeFile, type ValueChange } from "./approvals";
import { openChangeFile } from "./changeFiles";
import { ApprovalAuditTrail } from "./ApprovalAuditTrail";

interface ApprovalDetailProps {
  request: ApprovalRequest;
  /** The audit trail to show: the workflow history once read, else the request's own. */
  trail: ApprovalRequest["trail"];
  /** Shown under the audit trail title (history loading / not readable). */
  trailNote?: string | null;
  /** The values the request asks to change (a profile change); none for a Kebele assignment. */
  changes: ValueChange[];
  /** The rest of the submitted data: section, DA-ID and reason of a profile change; a Kebele assignment's details. */
  fields: { label: string; value: string }[];
  note: string;
  onNoteChange: (value: string) => void;
  /** False while a decision is being saved or for a role that may only read the queue. */
  canDecide: boolean;
  /** Opens the review dialog (reject) prefilled with the note. */
  onReview: () => void;
  onApprove: () => void;
}

export function ApprovalDetail({ request: selected, trail, trailNote, changes, fields, note, onNoteChange, canDecide, onReview, onApprove }: ApprovalDetailProps) {
  const open = isOpen(selected) && canDecide;
  // Every kind is approved or rejected through the workflow; only the wording differs.
  const isAssignment = selected.kind === "Assignment";
  const isBroadcast = selected.kind === "Broadcast";
  // A photo or certificate change: View opens the file of that side (old or new) in a dialog on this page.
  const { showFile, showLink, viewer } = useDocumentViewer();
  const [viewing, setViewing] = useState<string | null>(null);
  const [viewError, setViewError] = useState<string | null>(null);
  const view = async (file: ChangeFile, key: string) => {
    setViewError(null);
    setViewing(key);
    try {
      const opened = await openChangeFile(file, { daId: selected.daId, requestId: selected.id });
      if ("url" in opened) showLink(opened.url, opened.name, opened.type);
      else showFile(opened.blob, opened.name);
    } catch (err) {
      setViewError(err instanceof Error && err.message ? err.message : "The file could not be opened.");
    } finally {
      setViewing(null);
    }
  };
  const viewButton = (file: ChangeFile, key: string) => (
    <button
      type="button"
      disabled={viewing !== null}
      onClick={() => void view(file, key)}
      className="mt-1.5 flex h-7 items-center gap-1.5 rounded-md border border-brand-green bg-white px-2.5 text-[12.5px] font-semibold text-brand-green transition-colors hover:bg-brand-wash disabled:cursor-not-allowed disabled:opacity-60"
    >
      <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />
      </svg>
      {viewing === key ? "Opening…" : "View"}
    </button>
  );
  // Reject and Approve, shown in the header and again under the note, so a long request needs no scrolling to decide.
  const decisionButtons = (
    <div className="flex flex-wrap gap-3">
      <Button variant="dangerOutline" disabled={!open} onClick={onReview}>
        Reject
      </Button>
      <Button variant="brand" disabled={!open} onClick={onApprove}>
        Approve
      </Button>
    </div>
  );
  return (
    <Card className="flex animate-fade-in flex-col p-0 shadow-card">
      <div className="border-b border-line px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-[13px] uppercase tracking-wide text-slate-600">{isAssignment ? "Kebele assignment" : `DA ${selected.kind}`}</span>
            <Pill tone={APPROVAL_REQUEST_TONE[selected.status]}>{selected.status}</Pill>
          </div>
          <span className="text-[12px] text-slate-600">ID: {selected.id}</span>
        </div>
        <div className="mt-2.5 flex flex-wrap items-start justify-between gap-3">
          <h2 className="min-w-0 text-[20px] font-semibold tracking-tight text-ink">{selected.title}</h2>
          {decisionButtons}
        </div>
        <p className="mt-2 flex flex-wrap items-center gap-2 text-[13px] text-ink-soft">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-orange-100 text-[10px] font-semibold text-orange-700">{selected.submittedBy.initials}</span>
          Submitted by <span className="font-semibold text-ink">{selected.submittedBy.name}</span> (Agent ID: {selected.submittedBy.agentId})
          {/* A profile change does not carry the DA's Woreda. */}
          {selected.woreda && (
            <>
              <span className="h-1 w-1 rounded-full bg-subtle" aria-hidden="true" />
              {selected.woreda}
            </>
          )}
        </p>
      </div>

      {/* The audit trail first, then the values the request changes, then the rest of its submitted data. */}
      <div className="flex flex-1 flex-col gap-6 p-5">
        <ApprovalAuditTrail trail={trail} note={trailNote} />

        {changes.length > 0 && (
          <section className="overflow-hidden rounded-lg border border-line">
            <h3 className="border-b border-line bg-surface px-4 py-3 text-[14px] font-semibold text-ink">Values changed</h3>
            {viewError && <p className="border-b border-line bg-warning-wash px-4 py-2.5 text-[13px] text-orange-800">{viewError}</p>}
            <div className="overflow-x-auto">
              <table className="w-full min-w-[420px] text-left text-[14px]">
                <thead className="text-[13px] font-medium text-ink-soft">
                  <tr>
                    <th className="w-1/3 px-4 py-2.5 font-medium">Property</th>
                    <th className="w-1/3 px-4 py-2.5 font-medium">Original value</th>
                    <th className="w-1/3 px-4 py-2.5 font-medium">New value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line border-t border-line">
                  {changes.map((c, i) =>
                    c.rows ? (
                      // A list row (family member, education record, certificate): a heading line, then its details
                      // one per line, old beside new. Only a detail that differs is coloured.
                      <Fragment key={`${c.property}-${i}`}>
                        <tr className="bg-surface">
                          <td colSpan={3} className="px-4 py-2.5 font-semibold text-ink">
                            {c.property}
                            {c.action && <span className="ml-2 text-[12.5px] font-medium text-ink-soft">{c.action}</span>}
                          </td>
                        </tr>
                        {c.rows.map((line, j) => {
                          const differs = line.from !== line.to;
                          return (
                            <tr key={line.property}>
                              <td className="py-3 pl-8 pr-4 align-top text-ink-soft">{line.property}</td>
                              <td className={cn("break-words px-4 py-3 align-top text-ink", differs && line.from !== "—" && "bg-danger-wash")}>
                                {line.from}
                                {line.fromFile && viewButton(line.fromFile, `${i}-${j}-old`)}
                              </td>
                              <td className={cn("break-words px-4 py-3 align-top text-ink", differs && line.to !== "—" && "bg-brand-mint font-semibold")}>
                                {line.to}
                                {line.toFile && viewButton(line.toFile, `${i}-${j}-new`)}
                              </td>
                            </tr>
                          );
                        })}
                      </Fragment>
                    ) : (
                      <tr key={`${c.property}-${i}`}>
                        <td className="px-4 py-3 align-top text-ink">{c.property}</td>
                        <td className="break-words bg-danger-wash px-4 py-3 align-top text-ink">
                          {c.from}
                          {c.fromFile && viewButton(c.fromFile, `${i}-old`)}
                        </td>
                        <td className="break-words bg-brand-mint px-4 py-3 align-top font-semibold text-ink">
                          {c.to}
                          {c.toFile && viewButton(c.toFile, `${i}-new`)}
                        </td>
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        <section className="overflow-hidden rounded-lg border border-line">
          <h3 className="border-b border-line bg-surface px-4 py-3 text-[14px] font-semibold text-ink">Submitted data</h3>
          <dl className="grid grid-cols-1 md:grid-cols-2">
            {fields.map((row) => (
              <div key={row.label} className="flex items-start justify-between gap-4 border-b border-line px-4 py-3 text-[13.5px] md:odd:border-r">
                <dt className="shrink-0 text-ink-soft">{row.label}</dt>
                <dd className="min-w-0 break-words text-right font-semibold text-ink">{row.value}</dd>
              </div>
            ))}
          </dl>
        </section>

        <FormField label="Reviewer feedback note" htmlFor="reviewer-note">
          <Textarea
            id="reviewer-note"
            rows={4}
            value={note}
            disabled={!open}
            onChange={(e) => onNoteChange(e.target.value)}
            placeholder={isAssignment ? "Add a remark (kept on the assignment)..." : isBroadcast ? "Add a remark (kept on the broadcast)..." : "Add a remark (kept on the request)..."}
            className="bg-surface disabled:opacity-60"
          />
        </FormField>
      </div>

      <div className="flex flex-col gap-3 border-t border-line px-5 py-4 md:flex-row md:items-center md:justify-between">
        <p className="flex items-center gap-2 text-[13px] text-ink-soft">
          <svg className="h-4 w-4 shrink-0 text-muted" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" />
          </svg>
          {isAssignment
            ? "Approve moves the Kebele assignment on in its workflow; Reject needs a reason"
            : isBroadcast
              ? "Approve does not send the broadcast: it is sent from the Broadcast page afterwards. Reject needs a reason"
              : "Approve moves the profile change on in its workflow; Reject needs a reason"}
        </p>
        {decisionButtons}
      </div>
      {viewer}
    </Card>
  );
}
