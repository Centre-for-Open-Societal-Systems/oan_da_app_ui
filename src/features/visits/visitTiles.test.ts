import { describe, expect, it } from "vitest";
import { visitTiles, type ApiVisit } from "./api";

const visit = (physical_status: string, scheduled_at: string | null, completed_at: string | null = null) =>
  ({ name: `${physical_status}-${scheduled_at}`, physical_status, scheduled_at, completed_at }) as ApiVisit;

// Wednesday 3 Dec 2026: the week is Mon 30 Nov – Sun 6 Dec.
const NOW = new Date(2026, 11, 3, 10, 0);

describe("visitTiles", () => {
  it("counts this week's open visits, completed, missed / rescheduled and the on-time rate", () => {
    const tiles = visitTiles(
      [
        visit("Planned", "2026-11-30 09:00:00"),
        visit("Confirmed", "2026-12-06 15:00:00"),
        visit("Planned", "2026-12-07 09:00:00"), // next week
        visit("Physical Visit Complete", "2026-11-20 09:00:00", "2026-11-20 11:00:00"), // on time
        visit("Physical Visit Complete", "2026-11-21 09:00:00", "2026-11-23 10:00:00"), // late
        visit("Physical Visit Complete", null, "2026-11-25 10:00:00"), // never scheduled: not timed
        visit("Missed", "2026-11-18 09:00:00"),
        visit("Rescheduled", "2026-11-19 09:00:00"),
        visit("Cancelled", "2026-12-01 09:00:00"),
      ],
      NOW,
    );
    expect(tiles).toEqual({ plannedThisWeek: 2, completed: 3, missed: 2, onTimeRate: "50%" });
  });

  it("shows no on-time rate without timed completed visits", () => {
    expect(visitTiles([], NOW)).toEqual({ plannedThisWeek: 0, completed: 0, missed: 0, onTimeRate: "—" });
  });
});
