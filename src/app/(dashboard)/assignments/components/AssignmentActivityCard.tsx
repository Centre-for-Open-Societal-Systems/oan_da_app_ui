"use client";

import { Card } from "@/components/ui/Card";
import { activityTime, type AssignmentActivity } from "@/features/assignments";

/** "Recent assignment activity": the latest Kebele postings, transfers and farmer assignments. */
export function AssignmentActivityCard({ items, loading }: { items: AssignmentActivity[]; loading: boolean }) {
  return (
    <Card className="flex flex-col p-5 shadow-card">
      <h2 className="text-[16px] font-semibold text-ink">Recent assignment activity</h2>
      <p className="mt-0.5 text-[13px] text-muted">Latest allocations and transfer events</p>
      {loading ? (
        <p className="mt-5 text-[13px] text-muted">Loading activity…</p>
      ) : items.length === 0 ? (
        <p className="mt-5 text-[13px] text-muted">No assignment activity yet.</p>
      ) : (
        <ul className="mt-3 flex flex-col">
          {items.map((e) => (
            <li key={e.id} className="border-b border-line-soft py-3 last:border-b-0">
              <p className="flex gap-2.5 text-[14px] text-ink">
                <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-ink" aria-hidden="true" />
                <span>{e.text}</span>
              </p>
              {e.at && <p className="mt-1 text-[12.5px] text-subtle">{activityTime(e.at)}</p>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
