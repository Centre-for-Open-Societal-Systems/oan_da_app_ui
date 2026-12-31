import { authRequest } from "@/features/auth";

/**
 * GET /da-services/dashboard/geography-breakdown: one row per Woreda (level "woreda") or Kebele (level "kebele"), codes
 * only, with its Farmers, Agents and Grievances (and, for a Woreda, its Kebeles). Visibility is the caller's own
 * (User Permissions); the filters only narrow it. Names come from the geo Master Data, not from this call.
 */
export type GeographyLevel = "woreda" | "kebele";

export interface GeographyQuery {
  level: GeographyLevel;
  region?: string;
  zone?: string;
  woreda?: string;
  search?: string;
  limit?: number;
  start?: number;
}

export interface GeographyRow {
  /** The row's own code: a Woreda code (level woreda) or a Kebele code (level kebele). */
  code: string;
  /** The Woreda a Kebele lies in (level kebele) or the Zone a Woreda lies in (level woreda). */
  parent: string;
  farmers: number;
  /** Kebeles of the Woreda; only on a Woreda row. */
  kebeles: number | null;
  agents: number;
  grievances: number;
}

interface RawWoreda {
  woreda: string;
  zone: string;
  farmers: number;
  kebeles: number;
  agents: number;
  grievances: number;
}
interface RawKebele {
  kebele: string;
  woreda: string;
  farmers: number;
  agents: number;
  grievances: number;
}

/** The rows of one call, as the table reads them. `total` counts every row the caller may see, not just this page. */
export async function listGeographyBreakdown(q: GeographyQuery): Promise<{ rows: GeographyRow[]; total: number }> {
  const query = new URLSearchParams({ level: q.level, sort_by: "name", sort_order: "asc", limit: String(q.limit ?? 500), start: String(q.start ?? 0) });
  if (q.region) query.set("region", q.region);
  if (q.zone) query.set("zone", q.zone);
  if (q.woreda) query.set("woreda", q.woreda);
  if (q.search) query.set("search", q.search);
  const res = await authRequest<{ data: { rows: (RawWoreda | RawKebele)[]; total: number } }>(`/da-services/dashboard/geography-breakdown?${query}`);
  const rows = res.data.rows.map((r): GeographyRow =>
    q.level === "woreda"
      ? { code: (r as RawWoreda).woreda, parent: (r as RawWoreda).zone, farmers: r.farmers, kebeles: (r as RawWoreda).kebeles, agents: r.agents, grievances: r.grievances }
      : { code: (r as RawKebele).kebele, parent: (r as RawKebele).woreda, farmers: r.farmers, kebeles: null, agents: r.agents, grievances: r.grievances },
  );
  return { rows, total: res.data.total };
}
