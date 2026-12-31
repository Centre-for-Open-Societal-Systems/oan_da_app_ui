import { describe, expect, it } from "vitest";
import { visitTiles, type ApiVisit } from "./api";

const visit = (physical_status: string, scheduled_at: string | null, completed_at: string | null = null, planner_status?: string) =>
  ({ name: `${physical_status}-${scheduled_at}`, physical_status, scheduled_at, completed_at, planner_status }) as ApiVisit;

describe("visitTiles", () => {
  it("counts open (Planned, Confirmed, In progress) not yet due, overdue, completed, missed / rescheduled and the on-time rate", () => {
    const tiles = visitTiles([
      visit("Planned", "2026-11-30 09:00:00", null, "overdue"),
      visit("Confirmed", "2026-12-06 15:00:00"),
      visit("In progress", "2026-12-07 09:00:00"),
      visit("Physical Visit Complete", "2026-11-20 09:00:00", "2026-11-20 11:00:00"), // on time
      visit("Physical Visit Complete", "2026-11-21 09:00:00", "2026-11-23 10:00:00"), // late
      visit("Physical Visit Complete", null, "2026-11-25 10:00:00"), // never scheduled: not timed
      visit("Missed", "2026-11-18 09:00:00"),
      visit("Rescheduled", "2026-11-19 09:00:00"),
      visit("Cancelled", "2026-12-01 09:00:00"),
    ]);
    expect(tiles).toEqual({ planned: 2, overdue: 1, completed: 3, missed: 2, onTimeRate: "50%" });
  });

  it("counts a Missed visit rescheduled since (Superseded, is_missed) as missed, as the backend's summary does", () => {
    const superseded = { ...visit("Superseded", "2026-11-18 09:00:00"), is_missed: 1 };
    expect(visitTiles([superseded]).missed).toBe(1);
    expect(visitTiles([visit("Superseded", "2026-11-18 09:00:00")]).missed).toBe(0);
  });

  it("shows no on-time rate without timed completed visits", () => {
    expect(visitTiles([])).toEqual({ planned: 0, overdue: 0, completed: 0, missed: 0, onTimeRate: "—" });
  });
});
