import { visitFarmerLabel, visitTime, type ApiVisit } from "./api";
import { kebeleName } from "./kebeleNames";
import type { ArrivalState, PlannerStatus, PlannerVisit, TodaysVisit } from "./types";

// API visits in the planner's shapes. A visit without a farmer name shows the registry id instead.

/** Visits that no longer happen; the visit that replaced a rescheduled one has its own row. */
const OFF_PLANNER = ["Cancelled", "Rescheduled", "Superseded"];
const COMPLETE = "Physical Visit Complete";

export const isOnPlanner = (v: Pick<ApiVisit, "physical_status">) => !OFF_PLANNER.includes(v.physical_status);

export const toPlannerVisit = (v: ApiVisit): PlannerVisit => ({
  id: v.name,
  time: (visitTime(v) ?? "").slice(11, 16),
  farmerName: visitFarmerLabel(v),
  kebele: kebeleName(v.kebele) ?? "—",
  status: v.physical_status === "Missed" ? "overdue" : (v.planner_status ?? "scheduled"),
});

/** A row of GET /gatherings as the planner reads it: the visit-shaped keys the backend adds, and the title as the name. */
export interface PlannerGatheringRow {
  name: string;
  title?: string | null;
  scheduled_at: string;
  kebele?: string | null;
  /** Planned / Completed / Cancelled. */
  physical_status: string;
  ui_status: string;
  planner_status?: PlannerStatus;
  location?: { name?: string | null; lat?: number | null; lng?: number | null } | null;
}

/** A cancelled gathering does not happen, so the planner leaves it out. */
export const isGatheringOnPlanner = (g: Pick<PlannerGatheringRow, "physical_status">) => g.physical_status !== "Cancelled";

const gatheringName = (g: PlannerGatheringRow) => g.title?.trim() || g.name;

export const toPlannerGathering = (g: PlannerGatheringRow): PlannerVisit => ({
  id: g.name,
  time: g.scheduled_at.slice(11, 16),
  farmerName: gatheringName(g),
  kebele: kebeleName(g.kebele) ?? "—",
  status: g.planner_status ?? "scheduled",
  gathering: true,
  completable: g.physical_status === "Planned",
});

/** The calendar's cards by day ("2026-10-16"): visits and gatherings together, earliest first. */
export function plannerVisitsByDate(visits: ApiVisit[], gatherings: PlannerGatheringRow[] = []): Record<string, PlannerVisit[]> {
  const byDate: Record<string, PlannerVisit[]> = {};
  // A visit with no time at all (never scheduled, started or completed) has no day to sit on.
  for (const v of visits.filter(isOnPlanner)) {
    const when = visitTime(v);
    if (when) (byDate[when.slice(0, 10)] ??= []).push(toPlannerVisit(v));
  }
  if (gatherings.length === 0) return byDate;
  for (const g of gatherings.filter(isGatheringOnPlanner)) (byDate[g.scheduled_at.slice(0, 10)] ??= []).push(toPlannerGathering(g));
  for (const day of Object.values(byDate)) day.sort((a, b) => a.time.localeCompare(b.time));
  return byDate;
}

const arrivalState = (v: ApiVisit): ArrivalState => {
  if (v.physical_status === COMPLETE) return "done";
  return v.farmer_confirmation === "Confirmed" ? "confirmed" : "tentative";
};

// Only what the API says: a visit with no farmer confirmation (none sent, or "Unknown") has no note.
const arrivalNote = (v: ApiVisit) => {
  if (v.physical_status === "Missed" || v.physical_status === "In progress") return v.physical_status;
  const confirmation = v.farmer_confirmation && v.farmer_confirmation !== "Unknown" ? v.farmer_confirmation : "";
  return [confirmation, v.confirmation_note].filter(Boolean).join(" · ");
};

export const toTodaysVisit = (v: ApiVisit): TodaysVisit => ({
  id: v.name,
  farmerName: visitFarmerLabel(v),
  plannedArrival: (visitTime(v) ?? "").slice(11, 16),
  state: arrivalState(v),
  note: arrivalNote(v),
  kebele: kebeleName(v.kebele) ?? undefined,
  parcel: v.plot_ref ?? undefined,
  lat: v.location_lat ?? undefined,
  lng: v.location_lng ?? undefined,
});

/** A gathering in Today's visits: "Done" once its ui_status is Completed. */
export const toTodaysGathering = (g: PlannerGatheringRow): TodaysVisit => ({
  id: g.name,
  farmerName: gatheringName(g),
  plannedArrival: g.scheduled_at.slice(11, 16),
  state: g.ui_status === "Completed" ? "done" : "confirmed",
  note: g.location?.name ? `Gathering · ${g.location.name}` : "Gathering",
  kebele: kebeleName(g.kebele) ?? undefined,
  lat: g.location?.lat ?? undefined,
  lng: g.location?.lng ?? undefined,
  gathering: true,
  completable: g.physical_status === "Planned",
});
