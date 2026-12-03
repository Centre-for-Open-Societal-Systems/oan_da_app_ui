import { ADVISORY_VISIT_TYPE, listVisits } from "@/features/visits";
import { fetchGrievanceSummary } from "@/features/grievances";
import { listAgents } from "@/features/agents";
import { listFarmers } from "@/features/farmers";
import type { DateRange } from "./agentSummary";

// Dashboard KPI tiles, one feature API per tile (not GET /dashboard/summary). See the backend's
// "Dashboard tiles — per-feature APIs" doc. Follow Ups / Advisories Completed are completed visits of that visit_type.

export type KpiKey = "visitsCompleted" | "followUpsCompleted" | "advisoriesCompleted" | "raisedGrievances" | "agents" | "farmers";

/** The tiles each role sees, in order. DA has no Agents / Farmers tile. */
export function kpiTilesFor(role: string | null | undefined): KpiKey[] {
  const shared: KpiKey[] = ["visitsCompleted", "followUpsCompleted", "advisoriesCompleted", "raisedGrievances"];
  return role === "Supervisor" || role === "Executive" || role === "Admin" ? [...shared, "agents", "farmers"] : shared;
}

/** A number, null when the tile has no API yet, or the error text when the call failed. */
export type KpiValue = { value: number | null; error?: string };

const message = (err: unknown) => (err instanceof Error ? err.message : "Could not load");

/** The "All" card of /grievances/summary; without one, the sum of the status cards. */
export async function fetchRaisedGrievances(): Promise<number> {
  const cards = await fetchGrievanceSummary();
  const all = cards.find((c) => c.status === "All");
  return all ? all.count : cards.reduce((sum, c) => sum + (c.count || 0), 0);
}

/** The visit_type of a Follow Ups Completed visit (DA Visit's options); Advisories use ADVISORY_VISIT_TYPE. */
export const FOLLOW_UP_VISIT_TYPE = "Follow-up";
/** Pages of completed visits read for one count (500 each). */
const MAX_VISIT_PAGES = 20;

/**
 * Completed visits of `visitType` in the range: GET /visits?status=Completed&from&to&visit_type=. The backend does not
 * filter by visit_type yet, so the rows are read (500 a page) and counted by their visit_type; once it does, the
 * pages hold only that type and the count is the same.
 */
export async function countCompletedVisits(visitType: string, { from, to }: DateRange): Promise<number> {
  let count = 0;
  let start = 0;
  for (let page = 0; page < MAX_VISIT_PAGES; page++) {
    const { items, total } = await listVisits({ status: "Completed", from, to, visit_type: visitType, limit: 500, start });
    count += items.filter((v) => v.visit_type === visitType).length;
    start += items.length;
    if (items.length === 0 || start >= total) break;
  }
  return count;
}

const FETCHERS: Record<KpiKey, ((range: DateRange) => Promise<number>) | null> = {
  // GET /visits?status=Completed&from&to → meta.total
  visitsCompleted: async ({ from, to }) => (await listVisits({ status: "Completed", from, to, limit: 1 })).total,
  // GET /visits?status=Completed&visit_type=Follow-up, counted by visit_type
  followUpsCompleted: (range) => countCompletedVisits(FOLLOW_UP_VISIT_TYPE, range),
  // GET /visits?status=Completed&visit_type=Advisory, counted by visit_type
  advisoriesCompleted: (range) => countCompletedVisits(ADVISORY_VISIT_TYPE, range),
  // GET /grievances/summary; not date-ranged.
  raisedGrievances: () => fetchRaisedGrievances(),
  // GET /agents → data.total (DA Registry today; moves to the DA Hierarchy API when it ships).
  agents: async () => (await listAgents({ limit: 1 })).total,
  // GET /farmers → meta.number_of_items, same number as the farmers screen.
  farmers: async () => (await listFarmers({ pageSize: 1 })).total,
};

/** Reads every tile in `keys` at once; one failing call only marks its own tile. */
export async function fetchKpis(keys: KpiKey[], range: DateRange): Promise<Record<KpiKey, KpiValue>> {
  const results = await Promise.allSettled(keys.map((k) => (FETCHERS[k] ? FETCHERS[k](range) : Promise.resolve(null))));
  const out = {} as Record<KpiKey, KpiValue>;
  keys.forEach((k, i) => {
    const r = results[i];
    out[k] = r.status === "fulfilled" ? { value: r.value } : { value: null, error: message(r.reason) };
  });
  return out;
}
