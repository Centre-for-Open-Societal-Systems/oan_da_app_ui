import { describe, expect, it, vi } from "vitest";
import type { ApiAgent, HierarchyNode, TeamTreeNode } from "./api";
import { hierarchyNodeName, ownRowsFirst, resolveReportsTo, type ReportsToLookups } from "./myTeam";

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
