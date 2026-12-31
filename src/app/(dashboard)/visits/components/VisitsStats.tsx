"use client";

import { StatCard } from "@/components/ui/StatCard";
import { visitTiles, type ApiVisit } from "@/features/visits";

interface VisitsStatsProps {
  /** The visits the table shows for the picked day (or all dates), before its filters; null when they could not be read. */
  visits: ApiVisit[] | null;
  loading: boolean;
  /** More visits exist than were read, so the counts are a lower bound. */
  capped?: boolean;
  /** What the counts cover: "today", a day such as "04 Dec 2026", or "all dates". */
  scope: string;
}

// The Visits page tiles, counted over the same visits as the table below, so the numbers match its total.
export function VisitsStats({ visits, loading, capped = false, scope }: VisitsStatsProps) {
  const tiles = visits ? visitTiles(visits) : null;
  // "…" while loading, "—" when the visits could not be read, "N+" when there were more visits than were read.
  const show = (n: number | undefined) => (loading ? "…" : tiles === null ? "—" : `${n?.toLocaleString()}${capped ? "+" : ""}`);
  const hint = loading ? undefined : `For ${scope}`;

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
      <StatCard
        label="Planned"
        value={show(tiles?.planned)}
        hint={hint}
        accent="border-l-blue-600"
        tile="bg-info-tint text-blue-600"
        icon={
          <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="5" width="18" height="16" rx="2" />
            <path d="M8 3v4M16 3v4M3 10h18" />
          </svg>
        }
      />
      <StatCard
        label="Overdue"
        value={show(tiles?.overdue)}
        hint={hint}
        accent="border-l-amber-600"
        tile="bg-warning-wash text-amber-700"
        valueClassName="text-amber-700"
        icon={
          <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3 2" />
          </svg>
        }
      />
      <StatCard
        label="Completed"
        value={show(tiles?.completed)}
        hint={hint}
        accent="border-l-brand-green"
        tile="bg-brand-tint text-brand-green"
        valueClassName="text-brand-green"
        icon={
          <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="M8.5 12.5l2.5 2.5 4.5-5" />
          </svg>
        }
      />
      <StatCard
        label="Missed / rescheduled"
        value={show(tiles?.missed)}
        hint={hint}
        accent="border-l-danger"
        tile="bg-danger-tint text-danger"
        valueClassName="text-orange-700"
        icon={
          <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 3l10 18H2L12 3z" />
            <path d="M12 10v4M12 17.5h.01" />
          </svg>
        }
      />
    </div>
  );
}
