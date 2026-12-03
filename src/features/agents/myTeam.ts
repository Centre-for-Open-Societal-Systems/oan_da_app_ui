import { logFailedRequest } from "@/lib/devLog";
import { fetchAgentRecord, fetchMyTeamTree, listMyTeam, type AgentFilters, type ApiAgent, type HierarchyNode } from "./api";

/** The most rows GET /agents/my-team returns in one call. */
export const MY_TEAM_MAX_PAGE = 500;

/**
 * Every agent of the signed-in user's team that matches the search and filters, read page by page from
 * GET /agents/my-team (for an export of the whole team, not just the page on screen).
 */
export async function listWholeTeam(
  { search, filters }: { search?: string; filters?: AgentFilters } = {},
  list: typeof listMyTeam = listMyTeam,
): Promise<ApiAgent[]> {
  const agents: ApiAgent[] = [];
  for (let start = 0; ; start += MY_TEAM_MAX_PAGE) {
    const page = await list({ search, filters, limit: MY_TEAM_MAX_PAGE, start });
    agents.push(...page.agents);
    // Stop at the total, or on a short or empty page in case the total is missing.
    if (page.agents.length < MY_TEAM_MAX_PAGE || agents.length >= page.total) return agents;
  }
}

/** Runs `task` over the items with at most `limit` running at once; the results keep the items' order. */
export async function mapWithLimit<T, R>(items: readonly T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await task(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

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
