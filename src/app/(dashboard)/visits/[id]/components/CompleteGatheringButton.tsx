"use client";

import { cn } from "@/lib/utils";

/** "Mark completed" on a Planned gathering (POST /gatherings/{id}/complete). */
export function CompleteGatheringButton({ busy, onClick, className }: { busy: boolean; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className={cn(
        "w-fit shrink-0 rounded-full border border-brand-border bg-white px-3 py-0.5 text-[12px] font-semibold text-brand-green transition-colors hover:bg-brand-mint disabled:opacity-60",
        className,
      )}
    >
      {busy ? "Marking…" : "Mark completed"}
    </button>
  );
}

/** The small tag that tells a gathering apart from a visit. */
export function GatheringTag() {
  return <span className="shrink-0 rounded bg-violet-100 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-violet-700">Gathering</span>;
}

/** What the planner passes down for "Mark completed": the action and the gathering being completed right now. */
export interface GatheringActions {
  /** DA, Supervisor and Admin may complete a gathering; the Executive only reads. */
  canComplete: boolean;
  onComplete: (gathering: { id: string; farmerName: string }) => void;
  completingId: string | null;
  /** Opens the gathering's detail (a gathering has no visit page). */
  onOpen: (id: string) => void;
}
