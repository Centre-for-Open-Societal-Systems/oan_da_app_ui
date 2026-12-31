import { ADVISORY_VISIT_TYPE, listAllVisits, type ApiVisit } from "@/features/visits";
import { listGrievances } from "@/features/grievances";
import { listDaAgents, type AgentFilters } from "@/features/agents";
import { listFarmers } from "@/features/farmers";
import { ownAreaScope } from "@/features/geo";
import { useAuthStore } from "@/store/useAuthStore";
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

/**
 * The grievances raised in the range: the total of GET /grievances?from_date&to_date, asked for one row. (GET
 * /grievances/summary takes no dates, so its "All" card is the standing total, not the range's.)
 */
export async function fetchRaisedGrievances({ from, to }: DateRange): Promise<number> {
  return (await listGrievances({ fromDate: from, toDate: to, pageSize: 1 })).total;
}

/** The visit_type of a Follow Ups Completed visit (DA Visit's options); Advisories use ADVISORY_VISIT_TYPE. */
export const FOLLOW_UP_VISIT_TYPE = "Follow-up";

/**
 * The signed-in user's own area as the filters of POST /da-agents: the levels GET /me gives (ownAreaScope), as the
 * Agents / My Teams screen sends them. Empty for an Admin, who sees every Development Agent.
 */
function ownAgentFilters(): AgentFilters & { zone?: string[] } {
  const own = ownAreaScope(useAuthStore.getState().profile?.location).locked;
  return Object.fromEntries(Object.entries(own).map(([level, area]) => [level, [area.id]]));
}

/**
 * The Agents tile: the Development Agents of the DA Hierarchy in the user's own area (POST /da-agents → meta.total).
 * The same list and number as the Agents / My Teams screen the tile opens and as the dashboard's comparison table;
 * GET /agents counts the DA Registry's records instead, which need not be in the hierarchy.
 */
export async function fetchAgentCount(): Promise<number> {
  return (await listDaAgents({ filters: ownAgentFilters(), limit: 1, includeAttendance: false })).total;
}

/** The Completed visits of the range, read once and shared by the three visit tiles (see fetchKpis). */
type CompletedVisits = () => Promise<ApiVisit[]>;

const FETCHERS: Record<KpiKey, ((range: DateRange, completed: CompletedVisits) => Promise<number>) | null> = {
  // GET /visits?status=Completed&from&to, every page counted (meta.total is only the page's size)
  visitsCompleted: async (_range, completed) => (await completed()).length,
  // The same rows counted by visit_type (the backend does not filter by visit_type yet)
  followUpsCompleted: async (_range, completed) => (await completed()).filter((v) => v.visit_type === FOLLOW_UP_VISIT_TYPE).length,
  advisoriesCompleted: async (_range, completed) => (await completed()).filter((v) => v.visit_type === ADVISORY_VISIT_TYPE).length,
  // GET /grievances?from_date&to_date → its total, the same filter as the Grievances screen's date range.
  raisedGrievances: (range) => fetchRaisedGrievances(range),
  // POST /da-agents → meta.total, the number the Agents screen shows.
  agents: () => fetchAgentCount(),
  // GET /farmers → meta.number_of_items, same number as the farmers screen.
  farmers: async () => (await listFarmers({ pageSize: 1 })).total,
};

/** Reads every tile in `keys` at once; one failing call only marks its own tile. */
export async function fetchKpis(keys: KpiKey[], range: DateRange): Promise<Record<KpiKey, KpiValue>> {
  // One read of the Completed visits for the visit tiles, however many of them are shown.
  let completedRead: Promise<ApiVisit[]> | undefined;
  const completed: CompletedVisits = () =>
    (completedRead ??= listAllVisits({ status: "Completed", from: range.from, to: range.to }).then((r) => r.items));
  const results = await Promise.allSettled(keys.map((k) => (FETCHERS[k] ? FETCHERS[k](range, completed) : Promise.resolve(null))));
  const out = {} as Record<KpiKey, KpiValue>;
  keys.forEach((k, i) => {
    const r = results[i];
    out[k] = r.status === "fulfilled" ? { value: r.value } : { value: null, error: message(r.reason) };
  });
  return out;
}
