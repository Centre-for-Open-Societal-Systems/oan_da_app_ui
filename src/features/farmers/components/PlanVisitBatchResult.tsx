"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { cn } from "@/lib/utils";
import type { Farmer } from "../types";
import type { BatchVisitItem } from "../visitsApi";
import { FarmerAvatar } from "./FarmerAvatar";
import { AdvisoryQaFields } from "./AdvisoryQaFields";
import { ADVISORY_VISIT, fromVisitEdit, PRIORITY_LEVELS, registryCode, toVisitEdit, type BatchRow, type PlotLocation, type VisitEdit } from "./planVisit";
import { PlotLocationRow } from "./PlotLocationFields";
import { VisitItemFields } from "./VisitItemFields";

interface PlanVisitBatchResultProps {
  rows: BatchRow[];
  /** Drops a failed farmer from the batch. */
  onDiscard: (farmer: Farmer) => void;
  /** Sends one failed farmer again with the edited details. */
  onResubmit: (farmer: Farmer, request: BatchVisitItem) => Promise<void>;
  submitting?: boolean;
  /** The farmers were to be told by SMS (notify_farmer_sms). */
  notifySms?: boolean;
}

const visits = (n: number) => `${n} visit${n === 1 ? "" : "s"}`;

// Outcome of a batch plan: one row per farmer, planned (visit id) or failed (the backend's reason) with Edit /
// Discard. Edit opens everything that was sent for that farmer in the row (visit type, date, time, duration, purpose,
// priority, plot, SMS and the Advisory questions); Resubmit sends only them.
export function PlanVisitBatchResult({ rows, onDiscard, onResubmit, submitting, notifySms = true }: PlanVisitBatchResultProps) {
  const failed = rows.filter((r) => r.reason);
  const done = rows.length - failed.length;
  const [editing, setEditing] = useState<({ farmerId: string } & VisitEdit) | null>(null);
  const [editError, setEditError] = useState<string | null>(null);

  const patch = (change: Partial<BatchVisitItem>) => setEditing((e) => e && { ...e, request: { ...e.request, ...change } });
  const patchLocation = (_farmer: Farmer, change: Partial<PlotLocation>) => setEditing((e) => e && { ...e, location: { ...e.location, ...change } });
  const closeEdit = () => {
    setEditing(null);
    setEditError(null);
  };

  return (
    <div className="flex flex-col gap-4">
      <div className={cn("rounded-xl border px-4 py-3", failed.length === 0 ? "border-brand-border bg-brand-wash" : "border-line bg-surface-alt")} role="status">
        {done > 0 && <p className="text-[14.5px] font-semibold text-brand-green">{visits(done)} planned successfully</p>}
        {failed.length > 0 ? (
          <p className={cn("text-[13px] text-danger", done > 0 && "mt-1")}>
            {visits(failed.length)} could not be planned. Edit the details and resubmit, or discard {failed.length === 1 ? "it" : "them"}.
          </p>
        ) : (
          <p className="mt-1 text-[13px] text-muted">
            {notifySms && `${done === 1 ? "The farmer is" : "Each farmer is"} notified by SMS. `}The {done === 1 ? "visit is" : "visits are"} on the plan.
          </p>
        )}
      </div>

      <ul className="flex flex-col gap-2">
        {rows.map((r) => {
          const ok = !r.reason;
          const isEditing = editing?.farmerId === r.farmer.id;
          const req = isEditing ? editing.request : r.request;
          return (
            <li key={r.farmer.id} className={cn("rounded-xl border px-3 py-2.5", ok ? "border-brand-border bg-brand-wash" : "border-danger-border bg-danger-wash")}>
              <div className="flex items-start gap-3">
                <FarmerAvatar name={r.farmer.name} avatar={r.farmer.avatar} className="h-9 w-9 bg-white text-[13px]" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-semibold text-ink">{r.farmer.name}</p>
                  <p className="truncate text-[12px] text-muted">
                    {registryCode(r.farmer)} · {r.farmer.kebele}
                    {req ? ` · ${req.visit_type}` : ""}
                  </p>
                  {ok ? (
                    <p className="mt-0.5 text-[12.5px] text-brand-green">
                      Planned{r.when ? ` for ${r.when}` : ""}
                      {r.visitId ? ` · ${r.visitId}` : ""}
                    </p>
                  ) : (
                    <p className="mt-0.5 text-[12.5px] leading-snug text-danger">{r.reason}</p>
                  )}
                </div>
                {ok ? (
                  <span className="shrink-0 self-center text-[13px] font-semibold text-brand-green">Planned</span>
                ) : (
                  !isEditing && (
                    <div className="flex shrink-0 items-center gap-1.5 self-center">
                      {r.request && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditing({ farmerId: r.farmer.id, ...toVisitEdit(r.request!) });
                            setEditError(null);
                          }}
                          disabled={submitting}
                          className="h-7 rounded-md border border-brand-green bg-white px-2.5 text-[12.5px] font-semibold text-brand-green transition-colors hover:bg-brand-wash disabled:opacity-50"
                        >
                          Edit
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onDiscard(r.farmer)}
                        disabled={submitting}
                        className="h-7 rounded-md border border-danger-border bg-white px-2.5 text-[12.5px] font-semibold text-danger transition-colors hover:bg-danger-wash disabled:opacity-50"
                      >
                        Discard
                      </button>
                    </div>
                  )
                )}
              </div>

              {isEditing && (
                <form
                  className="mt-3 flex flex-col gap-3 rounded-lg border border-line bg-white p-3"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const { request, error } = fromVisitEdit(editing);
                    if (!request) return setEditError(error ?? "Check the details.");
                    await onResubmit(r.farmer, request);
                    closeEdit();
                  }}
                >
                  <VisitItemFields idPrefix={`edit-${r.farmer.id}`} value={editing.request} onChange={patch} />
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <FormField label="Priority" htmlFor={`edit-${r.farmer.id}-priority`}>
                      <Select id={`edit-${r.farmer.id}-priority`} className="h-9" value={editing.request.priority} onChange={(e) => patch({ priority: e.target.value as BatchVisitItem["priority"] })}>
                        {PRIORITY_LEVELS.map((p) => <option key={p}>{p}</option>)}
                      </Select>
                    </FormField>
                    <FormField label="Priority reason" htmlFor={`edit-${r.farmer.id}-priority-reason`} className="sm:col-span-2">
                      <Input id={`edit-${r.farmer.id}-priority-reason`} className="h-9" placeholder="e.g. Overdue by 4 days" maxLength={140} value={editing.request.priority_reason ?? ""} onChange={(e) => patch({ priority_reason: e.target.value })} />
                    </FormField>
                  </div>
                  <PlotLocationRow farmer={r.farmer} value={editing.location} onChange={patchLocation} showName={false} idPrefix="edit" />
                  {editing.request.visit_type === ADVISORY_VISIT && (
                    <AdvisoryQaFields idPrefix={`edit-${r.farmer.id}-qa`} items={editing.advisoryQa} onChange={(advisoryQa) => setEditing((e) => e && { ...e, advisoryQa })} />
                  )}
                  <label className={cn("flex items-center gap-2.5 text-[13.5px]", editing.request.farmer_mobile ? "cursor-pointer text-ink" : "cursor-not-allowed text-muted")}>
                    <Checkbox checked={editing.request.notify_farmer_sms} disabled={!editing.request.farmer_mobile} onChange={(e) => patch({ notify_farmer_sms: e.target.checked })} />
                    Notify the farmer by SMS{editing.request.farmer_mobile ? "" : " (no phone number)"}
                  </label>
                  {editError && <p role="alert" className="text-[12.5px] text-danger">{editError}</p>}
                  <div className="flex justify-end gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={closeEdit} disabled={submitting}>
                      Cancel
                    </Button>
                    <Button type="submit" variant="brand" size="sm" disabled={submitting}>
                      {submitting ? "Resubmitting…" : "Resubmit"}
                    </Button>
                  </div>
                </form>
              )}
            </li>
          );
        })}
      </ul>

      {failed.length > 0 && done > 0 && (
        <p className="text-[12.5px] leading-relaxed text-muted">
          The {visits(done)} planned {done === 1 ? "is" : "are"} saved. Resubmitting sends only the failed {failed.length === 1 ? "farmer" : "farmers"}; planned visits are not duplicated.
        </p>
      )}
    </div>
  );
}
