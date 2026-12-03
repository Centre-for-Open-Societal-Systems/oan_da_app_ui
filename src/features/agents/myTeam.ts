import { logFailedRequest } from "@/lib/devLog";
import { fetchAgentRecord, fetchMyTeamTree, type HierarchyNode } from "./api";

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
