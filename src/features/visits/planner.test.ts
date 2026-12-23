import { describe, expect, it } from "vitest";
import type { ApiVisit } from "./api";
import { plannerVisitsByDate, toPlannerGathering, toTodaysGathering, toTodaysVisit, type PlannerGatheringRow } from "./planner";

const visit = (over: Partial<ApiVisit>): ApiVisit => ({
  name: "V-1",
  da_id: "DA-1",
  farmer_id: "FRM-1",
  visit_type: "Advisory",
  purpose: null,
  scheduled_at: "2026-11-04T09:30:00",
  duration_min: 60,
  kebele: "Gedo",
  plot_ref: null,
  assigned_by: null,
  physical_status: "Planned",
  ui_status: "Planned",
  ...over,
});

describe("plannerVisitsByDate", () => {
  it("groups by day and leaves out visits that no longer happen", () => {
    const byDate = plannerVisitsByDate([
      visit({ name: "A", planner_status: "completed" }),
      visit({ name: "B", scheduled_at: "2026-11-05T10:00:00", physical_status: "Missed", planner_status: "scheduled" }),
      visit({ name: "C", physical_status: "Cancelled" }),
      visit({ name: "D", physical_status: "Rescheduled" }),
    ]);
    expect(Object.keys(byDate)).toEqual(["2026-11-04", "2026-11-05"]);
    expect(byDate["2026-11-04"]).toEqual([{ id: "A", time: "09:30", farmerName: "FRM-1", kebele: "Gedo", status: "completed" }]);
    expect(byDate["2026-11-05"][0].status).toBe("overdue");
  });
});

describe("toTodaysVisit", () => {
  it("reads the arrival state and note from the visit", () => {
    expect(toTodaysVisit(visit({ physical_status: "Physical Visit Complete" })).state).toBe("done");
    expect(toTodaysVisit(visit({ farmer_confirmation: "Confirmed", confirmation_note: "after 2 pm" }))).toMatchObject({ state: "confirmed", note: "Confirmed · after 2 pm" });
    // No confirmation from the API: no note is made up.
    expect(toTodaysVisit(visit({ farmer_confirmation: "Unknown" }))).toMatchObject({ state: "tentative", note: "" });
    expect(toTodaysVisit(visit({ farmer_confirmation: null })).note).toBe("");
    expect(toTodaysVisit(visit({ farmer_confirmation: "Declined" })).note).toBe("Declined");
  });
});

const gathering = (over: Partial<PlannerGatheringRow>): PlannerGatheringRow => ({
  name: "G-1",
  title: "Fertilizer training",
  scheduled_at: "2026-11-04T08:00:00",
  kebele: "Gedo",
  physical_status: "Planned",
  ui_status: "Planned",
  planner_status: "scheduled",
  location: { name: "FTC hall" },
  ...over,
});

describe("gatherings on the planner", () => {
  it("puts gatherings in the visits' day columns by time, titled, and leaves out cancelled ones", () => {
    const byDate = plannerVisitsByDate(
      [visit({ name: "A", planner_status: "scheduled" })],
      [gathering({}), gathering({ name: "G-2", physical_status: "Cancelled", ui_status: "Cancelled" })],
    );
    expect(byDate["2026-11-04"].map((v) => v.id)).toEqual(["G-1", "A"]);
    expect(byDate["2026-11-04"][0]).toEqual({ id: "G-1", time: "08:00", farmerName: "Fertilizer training", kebele: "Gedo", status: "scheduled", gathering: true, completable: true });
  });

  it("colours a gathering from planner_status and only lets a Planned one be completed", () => {
    const done = toPlannerGathering(gathering({ physical_status: "Completed", ui_status: "Completed", planner_status: "completed" }));
    expect(done).toMatchObject({ status: "completed", completable: false });
    expect(toPlannerGathering(gathering({ planner_status: "overdue" })).status).toBe("overdue");
  });

  it("reads a gathering as done in Today's visits from ui_status Completed", () => {
    expect(toTodaysGathering(gathering({}))).toMatchObject({ state: "confirmed", note: "Gathering · FTC hall", gathering: true, completable: true });
    expect(toTodaysGathering(gathering({ physical_status: "Completed", ui_status: "Completed", location: null }))).toMatchObject({ state: "done", note: "Gathering", completable: false });
  });
});
