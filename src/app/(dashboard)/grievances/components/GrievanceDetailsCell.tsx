import { Tooltip } from "@/components/ui/Tooltip";
import type { Grievance } from "@/features/grievances";

/**
 * The Details cell: the subject on one line and the type under it; on hover or keyboard focus a card with the full
 * subject, submitter, type, category and location.
 */
export function GrievanceDetailsCell({ grievance: g }: { grievance: Grievance }) {
  const rows: [string, string | undefined][] = [
    ["Submitted by", g.submitter],
    ["Type", g.type],
    ["Category", g.category],
    ["Location", g.location],
  ];

  const card = (
    <>
      <p className="text-[13.5px] font-semibold leading-snug text-ink break-words">{g.title || "—"}</p>
      <dl className="mt-2.5 flex flex-col gap-1.5">
        {rows
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <div key={label} className="flex gap-2 text-[12.5px] leading-snug">
              <dt className="w-[92px] shrink-0 text-muted">{label}</dt>
              <dd className="min-w-0 break-words text-slate-700">{value}</dd>
            </div>
          ))}
      </dl>
    </>
  );

  return (
    <Tooltip variant="card" content={card}>
      {/* Spans: the trigger is a span, so its children stay inline elements (shown as blocks). */}
      <span className="block truncate text-[13.5px] sm:text-[14px] font-semibold text-ink">{g.title || "—"}</span>
      {g.type && <span className="mt-0.5 block truncate text-[12px] text-muted">{g.type}</span>}
    </Tooltip>
  );
}
