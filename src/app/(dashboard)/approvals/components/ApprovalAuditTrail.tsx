import { cn } from "@/lib/utils";
import type { ApprovalRequest } from "@/features/agents";

/**
 * The audit trail as a row of steps, left to right, joined by a line. However many steps there are (submitted,
 * each approval or rejection, a remark, the step it waits on), their dots are spread evenly over the full width: the
 * first at the left edge, the last at the right one. A long trail scrolls sideways.
 * `note`: a line under the title, e.g. while the workflow history loads or when it could not be read.
 */
export function ApprovalAuditTrail({ trail, note }: { trail: ApprovalRequest["trail"]; note?: string | null }) {
  return (
    <section className="overflow-hidden rounded-lg border border-line">
      <h3 className="border-b border-line bg-surface px-4 py-3 text-[14px] font-semibold text-ink">Audit trail</h3>
      {note && <p className="border-b border-line-soft px-4 py-2 text-[12px] text-ink-soft">{note}</p>}
      <div className="overflow-x-auto">
        <ol className="flex w-full px-4 py-4">
          {trail.map((step, i) => {
            const last = i === trail.length - 1;
            // The last step is only as wide as its dot, so the line ends on it at the right edge; its text hangs to
            // the left of the dot, and the step before keeps that much room free. A single step stays at the left.
            const atEnd = last && i > 0;
            const beforeEnd = i === trail.length - 2;
            return (
              <li key={`${step.label}-${i}`} className={cn(atEnd ? "w-3 shrink-0" : "flex-1", !atEnd && (beforeEnd ? "min-w-[360px]" : "min-w-[180px]"))}>
                <div className="flex items-center">
                  <span className={cn("h-3 w-3 shrink-0 rounded-full border-2 border-brand-green", step.current ? "bg-brand-green" : "bg-white")} aria-hidden="true" />
                  {!last && <span className="mx-1 h-px flex-1 bg-slate-300" aria-hidden="true" />}
                </div>
                <div className={cn("mt-2", atEnd ? "-ml-[168px] w-[180px] text-right" : beforeEnd ? "pr-[184px]" : "pr-4")}>
                  <p className={cn("break-words text-[14px] font-semibold", step.current ? "text-brand-green" : "text-ink")}>{step.label}</p>
                  <p className="mt-0.5 text-[12px] text-ink-soft">{step.at}</p>
                  <p className="mt-0.5 break-words text-[12.5px] text-ink-soft">{step.detail}</p>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
