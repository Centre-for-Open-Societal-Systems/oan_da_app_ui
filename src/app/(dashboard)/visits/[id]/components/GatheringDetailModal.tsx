"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorAlert } from "@/components/ui/ErrorAlert";
import { Modal } from "@/components/ui/Modal";
import { Pill, type PillTone } from "@/components/ui/Pill";
import { Spinner } from "@/components/ui/Spinner";
import { fetchGathering, type ApiGatheringDetail } from "@/features/farmers";
import { formatVisitTime } from "@/features/visits";
import type { GatheringActions } from "./CompleteGatheringButton";

const STATUS_TONES: Record<string, PillTone> = { Planned: "blue", Completed: "green", Cancelled: "slate" };

interface GatheringDetailModalProps {
  id: string;
  /** Bumped after "Mark completed", so the detail is read again. */
  reload: number;
  gatherings: GatheringActions;
  onClose: () => void;
}

// A gathering's detail from GET /gatherings/{id}: title, time, venue, status and the invited farmers.
export function GatheringDetailModal({ id, reload, gatherings, onClose }: GatheringDetailModalProps) {
  // null while the first read runs; the previous detail stays on screen while a reload runs.
  const [state, setState] = useState<{ detail: ApiGatheringDetail | null; error: string | null } | null>(null);

  useEffect(() => {
    let current = true;
    fetchGathering(id)
      .then((detail) => current && setState({ detail, error: null }))
      .catch((err: unknown) => current && setState((prev) => ({ detail: prev?.detail ?? null, error: err instanceof Error ? err.message : "Could not load the gathering." })));
    return () => {
      current = false;
    };
  }, [id, reload]);

  const g = state?.detail;
  const title = g?.title?.trim() || id;
  const venue = [g?.location?.name, g?.location?.landmark].filter(Boolean).join(" · ");
  const attendees = g?.attendees ?? [];
  const showComplete = gatherings.canComplete && g?.status === "Planned";
  const busy = gatherings.completingId === id;

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={g ? title : "Gathering"}
      subtitle={id}
      size="lg"
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>Close</Button>
          {showComplete && (
            <Button type="button" variant="brand" disabled={busy} onClick={() => gatherings.onComplete({ id, farmerName: title })}>
              {busy ? "Marking…" : "Mark completed"}
            </Button>
          )}
        </>
      }
    >
      {state?.error && <ErrorAlert message={state.error} />}
      {!state && (
        <div className="flex justify-center py-8 text-brand-green"><Spinner className="h-6 w-6" /></div>
      )}
      {g && (
        <div className="flex flex-col gap-4">
          <dl className="grid grid-cols-1 gap-3 text-[13.5px] sm:grid-cols-3">
            <div>
              <dt className="text-[12px] font-medium text-muted">Time</dt>
              <dd className="mt-0.5 font-semibold text-ink">{formatVisitTime(g.scheduled_at) || "—"}</dd>
            </div>
            <div>
              <dt className="text-[12px] font-medium text-muted">Venue</dt>
              <dd className="mt-0.5 font-semibold text-ink">{venue || "—"}</dd>
            </div>
            <div>
              <dt className="text-[12px] font-medium text-muted">Status</dt>
              <dd className="mt-0.5">
                <Pill tone={STATUS_TONES[g.status] ?? "slate"} className="px-2.5 py-0.5 text-[12px]">{g.status}</Pill>
              </dd>
            </div>
          </dl>

          <div>
            <h4 className="text-[13.5px] font-semibold text-ink">Attendees ({attendees.length})</h4>
            {attendees.length === 0 ? (
              <p className="mt-1.5 text-[13px] text-muted">No farmers on this gathering.</p>
            ) : (
              <ul className="mt-2 flex flex-col divide-y divide-line rounded-lg border border-line">
                {attendees.map((a) => (
                  <li key={a.farmer_id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[13px]">
                    <div className="min-w-0">
                      <p className="font-semibold text-ink">{a.farmer_name || a.farmer_id}</p>
                      <p className="text-[12px] text-muted">{a.farmer_id} · {a.phone || "—"}</p>
                    </div>
                    {a.sms_status && <span className="shrink-0 rounded-full border border-line bg-surface px-2.5 py-0.5 text-[11.5px] font-medium text-slate-600">SMS {a.sms_status}</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
