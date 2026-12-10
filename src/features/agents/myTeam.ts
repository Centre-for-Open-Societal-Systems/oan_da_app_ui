import { logFailedRequest } from "@/lib/devLog";
import { fetchAgentRecord, fetchMyTeamTree, listDaAgents, type AgentFacets, type AgentFilters, type ApiAgent, type HierarchyNode } from "./api";

/** The most rows POST /da-services/da-agents returns in one call. */
export const MY_TEAM_MAX_PAGE = 500;

/**
 * Every Development Agent that matches the search and filters, read page by page from POST /da-services/da-agents
 * (for an export or a count of the whole list, not just the page on screen).
 */
export async function listWholeTeam(
  { search, filters }: { search?: string; filters?: AgentFilters & { zone?: string[] } } = {},
  list: typeof listDaAgents = listDaAgents,
): Promise<ApiAgent[]> {
  const agents: ApiAgent[] = [];
  for (let start = 0; ; start += MY_TEAM_MAX_PAGE) {
    const page = await list({ search, filters, limit: MY_TEAM_MAX_PAGE, start });
    agents.push(...page.agents);
    // Stop at the total, or on a short or empty page in case the total is missing.
    if (page.agents.length < MY_TEAM_MAX_PAGE || agents.length >= page.total) return agents;
  }
}

/** The fields the filter menus list, as the old facets named them. */
const FACET_FIELDS = ["region", "woreda", "kebele", "specialisation"] as const;

/**
 * The filter menus' options and counts, counted over these agents (the new list sends no facets). `labelOf` names a
 * code, e.g. a Region's name; the code itself when it is left out.
 */
export function facetsOf(agents: ApiAgent[], labelOf: (code: string) => string = (code) => code): AgentFacets {
  const facets: AgentFacets = {};
  for (const field of FACET_FIELDS) {
    const counts = new Map<string, number>();
    for (const a of agents) {
      const value = a[field];
      if (typeof value === "string" && value) counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    facets[field] = [...counts]
      .map(([value, count]) => ({ value, label: labelOf(value), count }))
      .sort((x, y) => x.label.localeCompare(y.label));
  }
  return facets;
}

export { mapWithLimit } from "@/lib/async";

/** The name a hierarchy node shows: its full name, else its portal user, else its record name. */
export const hierarchyNodeName = (node: HierarchyNode | null | undefined) => (node ? node.full_name || node.user || node.name : null);

/** The signed-in user's own rows first, the rest in the order they came. A copy; the input is left as it is. */
export function ownRowsFirst<T>(rows: readonly T[], isMe: (row: T) => boolean): T[] {
  const mine = rows.filter(isMe);
  return mine.length > 0 ? [...mine, ...rows.filter((row) => !isMe(row))] : [...rows];
}

export interface ReportsToSources {
  /** The name of reports_to of GET /agents/my-team (see hierarchyNodeName). */
  teamBossName: string | null;
  isDA: boolean;
  /** reports_to of GET /profile/my_profile: the boss's DA-ID. */
  profileBossId: string | null;
}

export interface ReportsToLookups {
  fetchMyTeamTree: typeof fetchMyTeamTree;
  fetchAgentRecord: typeof fetchAgentRecord;
}

const LOOKUPS: ReportsToLookups = { fetchMyTeamTree, fetchAgentRecord };

/**
 * Whom the signed-in user reports to, from the first source that answers:
 * 1. reports_to of GET /agents/my-team;
 * 2. for a DA, the root of GET /agents/my-team/tree when the team is "peers" (a DA's peers hang from their boss);
 * 3. the boss's DA-ID from my_profile, named from GET /agents/{da_id} (the DA-ID itself when that record is out of
 *    scope or has no name).
 * Null when none of them names anyone.
 */
export async function resolveReportsTo({ teamBossName, isDA, profileBossId }: ReportsToSources, lookups: ReportsToLookups = LOOKUPS): Promise<string | null> {
  if (teamBossName) return teamBossName;

  if (isDA) {
    try {
      const { team, tree } = await lookups.fetchMyTeamTree();
      const fromTree = team === "peers" ? hierarchyNodeName(tree) : null;
      if (fromTree) return fromTree;
    } catch (err) {
      logFailedRequest("GET /agents/my-team/tree", err);
    }
  }

  if (!profileBossId) return null;
  try {
    return (await lookups.fetchAgentRecord(profileBossId)).full_name?.trim() || profileBossId;
  } catch (err) {
    logFailedRequest(`GET /agents/${profileBossId}`, err);
    return profileBossId;
  }
}
