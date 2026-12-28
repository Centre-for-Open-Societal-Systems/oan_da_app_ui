// Supervisors and teams from the DA Hierarchy (GET /agents/my-team/tree): one row per Supervisor, with the areas
// they and their reports cover, so the tab can filter them by Region, Zone, Woreda and Kebele.
import type { TeamTreeNode } from "@/features/agents";
import { AREA_LEVELS, areaCodesOf, type AreaLevel } from "@/features/geo";
import { roleOfNode } from "./fromApi";

export type AreaCodes = Partial<Record<AreaLevel, string>>;

export interface SupervisorRow {
  /** The DA Hierarchy node's name. */
  id: string;
  name: string;
  user: string | null;
  /** The supervisor's DA-ID from the DA Hierarchy node, shown under the name. */
  daId?: string | null;
  /** The designation as set on the node; "Supervisor" when it has none. */
  title: string;
  /** Who the supervisor reports to; null at the top of the tree. */
  reportsTo: string | null;
  /** The supervisor's own area, from the region down. */
  area: AreaCodes;
  /** Every area code at each level held by the supervisor or anyone under them. */
  covers: Record<AreaLevel, string[]>;
  /** DAs under the supervisor, at any depth. */
  agents: number;
  /** The DA Hierarchy names of those DAs, to count each DA once across supervisors. */
  agentIds: string[];
  /** People who report to the supervisor directly. */
  directReports: number;
}

const personName = (node: TeamTreeNode) => node.full_name?.trim() || node.user || node.name;

/**
 * The node's area at every level it sets: its own fields, with the levels above filled in from a geo Master Data code
 * (a Woreda ET040101 gives Region ET04 and Zone ET0401). A level the node sets itself is kept as it is.
 */
export function areaOfNode(node: Pick<TeamTreeNode, AreaLevel>): AreaCodes {
  const deepest = [...AREA_LEVELS].reverse().map((l) => node[l]).find((c) => !!c);
  const own = Object.fromEntries(AREA_LEVELS.filter((l) => node[l]).map((l) => [l, node[l]!]));
  return { ...areaCodesOf(deepest), ...own };
}

function walk(node: TeamTreeNode): { covers: Record<AreaLevel, Set<string>>; agents: Set<string> } {
  const covers = Object.fromEntries(AREA_LEVELS.map((l) => [l, new Set<string>()])) as Record<AreaLevel, Set<string>>;
  const area = areaOfNode(node);
  for (const l of AREA_LEVELS) if (area[l]) covers[l].add(area[l]!);
  const agents = new Set<string>();
  for (const r of node.reports ?? []) {
    const below = walk(r);
    for (const l of AREA_LEVELS) for (const c of below.covers[l]) covers[l].add(c);
    for (const a of below.agents) agents.add(a);
    if (r.user && roleOfNode(r) === "DA") agents.add(r.name);
  }
  return { covers, agents };
}

/** Every Supervisor in the tree (a person whose designation, or reports, make them one), top down. */
export function supervisorRows(tree: TeamTreeNode | null): SupervisorRow[] {
  const rows: SupervisorRow[] = [];
  const visit = (node: TeamTreeNode, parent: TeamTreeNode | null) => {
    if (node.user && roleOfNode(node) === "Supervisor") {
      const { covers, agents } = walk(node);
      rows.push({
        id: node.name,
        name: personName(node),
        user: node.user,
        daId: node.da_id ?? null,
        title: node.designation?.trim() || "Supervisor",
        reportsTo: parent?.user ? personName(parent) : null,
        area: areaOfNode(node),
        covers: Object.fromEntries(AREA_LEVELS.map((l) => [l, [...covers[l]].sort((a, b) => a.localeCompare(b))])) as Record<AreaLevel, string[]>,
        agents: agents.size,
        agentIds: [...agents].sort((a, b) => a.localeCompare(b)),
        directReports: (node.reports ?? []).length,
      });
    }
    for (const r of node.reports ?? []) visit(r, node);
  };
  if (tree) visit(tree, null);
  return rows;
}

/** The location filters: selected area codes per level (an empty or missing set = every area). */
export type AreaFilters = Partial<Record<AreaLevel, Set<string>>>;

/** True when, at every level with a selection, the supervisor or someone under them is in one of the selected areas. */
export function supervisorInAreas(row: SupervisorRow, filters: AreaFilters): boolean {
  return AREA_LEVELS.every((l) => {
    const picked = filters[l];
    return !picked || picked.size === 0 || row.covers[l].some((c) => picked.has(c));
  });
}

/** True when the search text is in the supervisor's name, user, designation, reports-to or an area name. */
export function supervisorMatchesQuery(row: SupervisorRow, query: string, names: Record<string, string> = {}): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const areas = AREA_LEVELS.flatMap((l) => row.covers[l]).flatMap((c) => [c, names[c] ?? ""]);
  return [row.name, row.user ?? "", row.title, row.reportsTo ?? "", ...areas].some((v) => v.toLowerCase().includes(q));
}

/** The tiles over these supervisors: how many, and their DAs (each DA once). */
export function supervisorTotals(rows: SupervisorRow[]): { supervisors: number; agents: number } {
  return { supervisors: rows.length, agents: new Set(rows.flatMap((r) => r.agentIds)).size };
}

/** Each area code's parents as the DA Hierarchy nodes that hold it give them (a Woreda's Region and Zone). */
export function areaParents(tree: TeamTreeNode | null): Record<string, AreaCodes> {
  const parents: Record<string, AreaCodes> = {};
  const visit = (node: TeamTreeNode) => {
    const area = areaOfNode(node);
    AREA_LEVELS.forEach((level, i) => {
      const code = area[level];
      if (!code) return;
      const above = Object.fromEntries(AREA_LEVELS.slice(0, i).filter((l) => area[l]).map((l) => [l, area[l]!]));
      parents[code] = { ...parents[code], ...above };
    });
    for (const r of node.reports ?? []) visit(r);
  };
  if (tree) visit(tree);
  return parents;
}

/**
 * The codes of `level` that sit under the areas chosen above it, for cascading filters: with Region ET04 chosen, only
 * ET04's Woredas; with ET03 and ET04 chosen, the Woredas of both. A level with nothing chosen does not narrow. A code
 * whose parent at a chosen level is not known is left out.
 */
export function codesUnder(level: AreaLevel, codes: string[], chosen: AreaFilters, parents: Record<string, AreaCodes>): string[] {
  const above = AREA_LEVELS.slice(0, AREA_LEVELS.indexOf(level)).filter((l) => (chosen[l]?.size ?? 0) > 0);
  return codes.filter((c) =>
    above.every((l) => {
      const parent = parents[c]?.[l] ?? areaCodesOf(c)[l];
      return !!parent && chosen[l]!.has(parent);
    }),
  );
}

/** The selection without the areas that fall outside those chosen above them: unticking a Region drops its Woredas. */
export function pruneAreas(chosen: AreaFilters, parents: Record<string, AreaCodes>): Record<AreaLevel, Set<string>> {
  const out = Object.fromEntries(AREA_LEVELS.map((l) => [l, new Set<string>()])) as Record<AreaLevel, Set<string>>;
  for (const l of AREA_LEVELS) out[l] = new Set(codesUnder(l, [...(chosen[l] ?? [])], out, parents));
  return out;
}
