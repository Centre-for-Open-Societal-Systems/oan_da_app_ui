import { areaName } from "@/features/masterData";
// Kebele breakdown from My Teams (GET /agents/my-team: the DAs of the user's team in the DA Hierarchy) and the geo
// Master Data. No DA Registry call: a kebele's agents are the team's DAs posted there, its farmers their farmer counts.

/** The fields of a My Teams row the breakdown reads. */
export interface TeamAgentArea {
  woreda?: string | null;
  woreda_name?: string | null;
  kebele?: string | null;
  kebele_name?: string | null;
  farmer_count?: number | null;
}

/** A geo Master Data kebele: its code, name and the code of its Woreda. */
export interface GeoKebele {
  code: string;
  name: string;
  parent: string;
}

export interface TeamKebeleRow {
  code: string;
  name: string;
  /** The Woreda's code; "" when neither the geo Master Data nor a DA gives it. */
  woreda: string;
  woredaName: string;
  /** Farmers of the DAs posted to the kebele (their DA Hierarchy farmer counts). */
  farmers: number;
  /** DAs of the team posted to the kebele. */
  agents: number;
}

/**
 * One row per kebele: every geo kebele of the Woredas in scope (0 agents where no DA is posted), plus every kebele a DA
 * of the team is posted to. A DA with no kebele is left out. Sorted by Woreda, then kebele name.
 */
export function kebeleRowsFromTeam(agents: TeamAgentArea[], geoKebeles: GeoKebele[] = []): TeamKebeleRow[] {
  const rows = new Map<string, TeamKebeleRow>();
  const woredaNames = new Map<string, string>();
  for (const a of agents) if (a.woreda && a.woreda_name) woredaNames.set(a.woreda, a.woreda_name);

  for (const k of geoKebeles) {
    rows.set(k.code, { code: k.code, name: k.name || areaName(k.code), woreda: k.parent, woredaName: "", farmers: 0, agents: 0 });
  }
  for (const a of agents) {
    if (!a.kebele) continue;
    const row = rows.get(a.kebele) ?? { code: a.kebele, name: a.kebele_name || a.kebele, woreda: a.woreda ?? "", woredaName: "", farmers: 0, agents: 0 };
    if (!row.woreda && a.woreda) row.woreda = a.woreda;
    if (row.name === row.code && a.kebele_name) row.name = a.kebele_name;
    row.agents += 1;
    row.farmers += a.farmer_count ?? 0;
    rows.set(a.kebele, row);
  }
  return [...rows.values()]
    .map((r) => ({ ...r, woredaName: woredaNames.get(r.woreda) ?? r.woreda }))
    .sort((x, y) => x.woredaName.localeCompare(y.woredaName) || x.name.localeCompare(y.name));
}

/** The Woreda codes a team covers: the ones the API names for it, plus every Woreda a DA of it is posted to. */
export function teamWoredas(areas: string[], agents: TeamAgentArea[]): string[] {
  return [...new Set([...areas, ...agents.map((a) => a.woreda ?? "")].filter(Boolean))].sort((a, b) => a.localeCompare(b));
}
