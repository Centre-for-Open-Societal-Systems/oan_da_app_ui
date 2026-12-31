import { describe, expect, it, vi } from "vitest";
import type { ApiAgent, HierarchyNode, TeamTreeNode } from "./api";
import { MY_TEAM_MAX_PAGE, hierarchyNodeName, listWholeTeam, mapWithLimit, ownRowsFirst, resolveReportsTo, type ReportsToLookups } from "./myTeam";

const node = (over: Partial<HierarchyNode> = {}): HierarchyNode => ({
  name: "HR-EMP-0001",
  user: "boss@iam.internal",
  full_name: "Nikhil Kadu",
  designation: null,
  region: null,
  zone: null,
  woreda: null,
  kebele: null,
  is_group: true,
  ...over,
});

const lookups = (tree: { team: string; tree: HierarchyNode | null } | Error, record: Partial<ApiAgent> | Error): ReportsToLookups => ({
  fetchMyTeamTree: vi.fn(async () => {
    if (tree instanceof Error) throw tree;
    return tree as { team: never; tree: TeamTreeNode | null };
  }),
  fetchAgentRecord: vi.fn(async () => {
    if (record instanceof Error) throw record;
    return record as ApiAgent;
  }),
});

describe("hierarchyNodeName", () => {
  it("prefers the full name, then the portal user, then the record name", () => {
    expect(hierarchyNodeName(node())).toBe("Nikhil Kadu");
    expect(hierarchyNodeName(node({ full_name: null }))).toBe("boss@iam.internal");
    expect(hierarchyNodeName(node({ full_name: null, user: null }))).toBe("HR-EMP-0001");
    expect(hierarchyNodeName(null)).toBeNull();
  });
});

describe("resolveReportsTo", () => {
  it("1. uses the team list's reports_to and asks nothing else", async () => {
    const l = lookups({ team: "peers", tree: node({ full_name: "Tree Boss" }) }, { full_name: "Record Boss" });
    await expect(resolveReportsTo({ teamBossName: "Team Boss", isDA: true, profileBossId: "DA-1" }, l)).resolves.toBe("Team Boss");
    expect(l.fetchMyTeamTree).not.toHaveBeenCalled();
    expect(l.fetchAgentRecord).not.toHaveBeenCalled();
  });

  it("2. for a DA, takes the root of a 'peers' team tree", async () => {
    const l = lookups({ team: "peers", tree: node({ full_name: "Tree Boss" }) }, { full_name: "Record Boss" });
    await expect(resolveReportsTo({ teamBossName: null, isDA: true, profileBossId: "DA-1" }, l)).resolves.toBe("Tree Boss");
    expect(l.fetchAgentRecord).not.toHaveBeenCalled();
  });

  it("does not read the tree for another role, nor take its root unless the team is 'peers'", async () => {
    const officer = lookups({ team: "peers", tree: node({ full_name: "Tree Boss" }) }, { full_name: "Record Boss" });
    await expect(resolveReportsTo({ teamBossName: null, isDA: false, profileBossId: "DA-1" }, officer)).resolves.toBe("Record Boss");
    expect(officer.fetchMyTeamTree).not.toHaveBeenCalled();

    const ownTeam = lookups({ team: "reports", tree: node({ full_name: "Me" }) }, { full_name: "Record Boss" });
    await expect(resolveReportsTo({ teamBossName: null, isDA: true, profileBossId: "DA-1" }, ownTeam)).resolves.toBe("Record Boss");
  });

  it("3. names my_profile's reports_to from the DA record, or shows the DA-ID when that fails or has no name", async () => {
    const failingTree = lookups(new Error("500"), { full_name: "Record Boss" });
    await expect(resolveReportsTo({ teamBossName: null, isDA: true, profileBossId: "DA-9" }, failingTree)).resolves.toBe("Record Boss");
    expect(failingTree.fetchAgentRecord).toHaveBeenCalledWith("DA-9");

    const noName = lookups({ team: "none", tree: null }, { full_name: "  " });
    await expect(resolveReportsTo({ teamBossName: null, isDA: false, profileBossId: "DA-9" }, noName)).resolves.toBe("DA-9");

    const outOfScope = lookups({ team: "none", tree: null }, new Error("403"));
    await expect(resolveReportsTo({ teamBossName: null, isDA: false, profileBossId: "DA-9" }, outOfScope)).resolves.toBe("DA-9");
  });

  it("is null when no source names anyone", async () => {
    const l = lookups({ team: "none", tree: null }, { full_name: "x" });
    await expect(resolveReportsTo({ teamBossName: null, isDA: true, profileBossId: null }, l)).resolves.toBeNull();
    expect(l.fetchAgentRecord).not.toHaveBeenCalled();
  });
});

describe("listWholeTeam", () => {
  const agents = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ da_id: `DA-${from + i}` }) as ApiAgent);
  const page = (list: ApiAgent[], total: number) => ({ team: "all" as const, root: null, areas: [], reportsTo: null, agents: list, total, facets: {} });

  it("reads every page of 500 with the same search and filters until the total", async () => {
    const list = vi.fn()
      .mockResolvedValueOnce(page(agents(0, MY_TEAM_MAX_PAGE), 1_050))
      .mockResolvedValueOnce(page(agents(500, MY_TEAM_MAX_PAGE), 1_050))
      .mockResolvedValueOnce(page(agents(1_000, 50), 1_050));
    const all = await listWholeTeam({ search: "abe", filters: { kebele: ["K1"] } }, list);
    expect(all).toHaveLength(1_050);
    expect(list.mock.calls.map(([p]) => p.start)).toEqual([0, 500, 1_000]);
    expect(list).toHaveBeenCalledWith({ search: "abe", filters: { kebele: ["K1"] }, limit: MY_TEAM_MAX_PAGE, start: 0 });
  });

  it("stops after one call for a small team", async () => {
    const list = vi.fn().mockResolvedValueOnce(page(agents(0, 3), 3));
    await expect(listWholeTeam({}, list)).resolves.toHaveLength(3);
    expect(list).toHaveBeenCalledTimes(1);
  });
});

describe("mapWithLimit", () => {
  it("keeps the order and never runs more than the limit at once", async () => {
    let running = 0;
    let peak = 0;
    const out = await mapWithLimit([5, 1, 4, 2, 3], 2, async (n) => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, n));
      running--;
      return n * 10;
    });
    expect(out).toEqual([50, 10, 40, 20, 30]);
    expect(peak).toBe(2);
  });
});

describe("ownRowsFirst", () => {
  const rows = [{ id: "DA-1" }, { id: "DA-2" }, { id: "DA-3" }];

  it("moves the signed-in user's row to the top and keeps the rest in order", () => {
    expect(ownRowsFirst(rows, (r) => r.id === "DA-3").map((r) => r.id)).toEqual(["DA-3", "DA-1", "DA-2"]);
  });

  it("keeps the order when the user is not on the page, without changing the input", () => {
    const out = ownRowsFirst(rows, () => false);
    expect(out.map((r) => r.id)).toEqual(["DA-1", "DA-2", "DA-3"]);
    expect(out).not.toBe(rows);
  });
});
