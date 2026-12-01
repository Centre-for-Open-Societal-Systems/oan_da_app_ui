import { describe, expect, it } from "vitest";
import type { TeamTreeNode } from "@/features/agents";
import { findSelfId, placeOfNode, roleOfNode, treeFromApi } from "./fromApi";

const node = (over: Partial<TeamTreeNode> & { name: string }): TeamTreeNode => ({
  user: over.name,
  full_name: null,
  designation: null,
  region: null,
  zone: null,
  woreda: null,
  kebele: null,
  is_group: false,
  da_id: null,
  reports: [],
  ...over,
});

// The local DA Hierarchy: the unnamed top node, the Administrator, a Supervisor with two DAs, a DA straight under the admin.
const TREE = node({
  name: "All DA Hierarchy",
  user: null,
  full_name: "All DA Hierarchy",
  is_group: true,
  reports: [
    node({
      name: "Administrator",
      full_name: "Administrator",
      designation: "Admin",
      is_group: true,
      reports: [
        node({
          name: "sup.demo@da.local",
          full_name: "Almaz",
          designation: "Supervisor",
          region: "ET04",
          woreda: "ET04-W01",
          is_group: true,
          reports: [
            node({ name: "da.demo@da.local", full_name: "Abebe", designation: "Development Agent", da_id: "DA-000001" }),
            node({ name: "da2.test@da.local", full_name: "Marta", designation: "Development Agent" }),
          ],
        }),
        node({ name: "da5.demo@da.local", full_name: "Tsegaye", designation: "Development Agent", kebele: "ET04-W02-K01" }),
      ],
    }),
  ],
});

describe("treeFromApi", () => {
  it("builds the tree from the DA Hierarchy, skipping the unnamed top node", () => {
    const root = treeFromApi(TREE)!;
    expect(root).toMatchObject({ id: "Administrator", name: "Administrator", role: "Admin" });
    expect(root.reports?.map((e) => [e.name, e.role, e.place])).toEqual([
      ["Almaz", "Supervisor", "ET04-W01 woreda"],
      ["Tsegaye", "DA", "ET04-W02-K01 kebele"],
    ]);
    expect(root.reports?.[0]?.reports?.map((e) => [e.name, e.daId])).toEqual([
      ["Abebe", "DA-000001"],
      ["Marta", null],
    ]);
  });

  it("keeps the top node when it has several children, and is null without a tree", () => {
    const two = node({ name: "All DA Hierarchy", user: null, is_group: true, reports: [node({ name: "a" }), node({ name: "b" })] });
    expect(treeFromApi(two)?.id).toBe("All DA Hierarchy");
    expect(treeFromApi(null)).toBeNull();
  });
});

describe("roleOfNode / placeOfNode", () => {
  it("reads the role from the designation, else from is_group", () => {
    expect(roleOfNode({ designation: "Woreda Head", is_group: true })).toBe("WoredaHead");
    expect(roleOfNode({ designation: "Region Executive", is_group: true })).toBe("Executive");
    expect(roleOfNode({ designation: null, is_group: true })).toBe("Supervisor");
    expect(roleOfNode({ designation: null, is_group: false })).toBe("DA");
  });

  it("names the most specific level", () => {
    expect(placeOfNode({ region: "ET04", zone: null, woreda: null, kebele: null })).toBe("ET04");
    expect(placeOfNode({ region: null, zone: null, woreda: null, kebele: null })).toBe("");
  });
});

describe("findSelfId", () => {
  it("finds the signed-in user's node by login, ignoring case", () => {
    expect(findSelfId(treeFromApi(TREE), ["DA2.TEST@da.local"])).toBe("da2.test@da.local");
    expect(findSelfId(treeFromApi(TREE), ["nobody@x"])).toBeNull();
  });
});
