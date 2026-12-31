import { describe, expect, it } from "vitest";
import type { TeamTreeNode } from "@/features/agents";
import { employeeMatches } from "./data";
import { findSelfId, placeOfNode, roleLabel, roleOfNode, treeAreaCodes, treeFromApi } from "./fromApi";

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
          woreda: "ET040101",
          is_group: true,
          reports: [
            node({ name: "da.demo@da.local", full_name: "Abebe", designation: "Development Agent", da_id: "DA-000001" }),
            node({ name: "da2.test@da.local", full_name: "Marta", designation: "Development Agent" }),
          ],
        }),
        node({ name: "da5.demo@da.local", full_name: "Tsegaye", designation: "Development Agent", kebele: "ET04010201" }),
      ],
    }),
  ],
});

describe("treeFromApi", () => {
  it("builds the tree from the DA Hierarchy, skipping the unnamed top node", () => {
    const [root, ...more] = treeFromApi(TREE);
    expect(more).toEqual([]);
    expect(root).toMatchObject({ id: "Administrator", name: "Administrator", role: "Admin" });
    expect(root!.reports?.map((e) => [e.name, e.role, e.place])).toEqual([
      ["Almaz", "Supervisor", "ET040101 woreda"],
      ["Tsegaye", "DA", "ET04010201 kebele"],
    ]);
    expect(root!.reports?.[0]?.reports?.map((e) => [e.name, e.daId])).toEqual([
      ["Abebe", "DA-000001"],
      ["Marta", null],
    ]);
  });

  it("makes the children of an unnamed top node with several children the top rows, never a person", () => {
    const two = node({
      name: "All DA Hierarchy",
      user: null,
      is_group: true,
      reports: [node({ name: "a", designation: "Supervisor", is_group: true }), node({ name: "b" })],
    });
    expect(treeFromApi(two).map((e) => [e.id, e.role])).toEqual([
      ["a", "Supervisor"],
      ["b", "DA"],
    ]);
    expect(treeFromApi(node({ name: "All DA Hierarchy", user: null, is_group: true }))).toEqual([]);
    expect(treeFromApi(null)).toEqual([]);
  });

  it("keeps a top node that is a person (the caller's own node)", () => {
    const own = node({ name: "sup.demo@da.local", designation: "Supervisor", is_group: true, reports: [node({ name: "x" })] });
    expect(treeFromApi(own).map((e) => e.id)).toEqual(["sup.demo@da.local"]);
  });

  it("shows area names once they are read, and the codes until then", () => {
    const names = { ET040101: "Bako Tibe", ET04010201: "Gedo" };
    const [root] = treeFromApi(TREE, names);
    expect(root!.reports?.map((e) => e.place)).toEqual(["Bako Tibe woreda", "Gedo kebele"]);
  });
});

describe("treeAreaCodes", () => {
  it("lists every area code in the tree once", () => {
    expect(treeAreaCodes(TREE).sort()).toEqual(["ET04", "ET040101", "ET04010201"]);
    expect(treeAreaCodes(null)).toEqual([]);
  });
});

describe("roleOfNode / placeOfNode", () => {
  it("reads the role from the designation, else from is_group", () => {
    expect(roleOfNode({ designation: "Woreda Head", is_group: true })).toBe("WoredaHead");
    expect(roleOfNode({ designation: "Region Executive", is_group: true })).toBe("Executive");
    expect(roleOfNode({ designation: "Administrator", is_group: true })).toBe("Admin");
    expect(roleOfNode({ designation: " DA ", is_group: false })).toBe("DA");
    expect(roleOfNode({ designation: null, is_group: true })).toBe("Supervisor");
    expect(roleOfNode({ designation: null, is_group: false })).toBe("DA");
  });

  it("reads DA_POSITION codes as well as labels", () => {
    expect(roleOfNode({ designation: "DEVELOPMENT_AGENT", is_group: true })).toBe("DA");
    expect(roleOfNode({ designation: "SUPERVISOR", is_group: false })).toBe("Supervisor");
    expect(roleOfNode({ designation: "WOREDA_HEAD", is_group: false })).toBe("WoredaHead");
    expect(roleOfNode({ designation: "REGIONAL_EXECUTIVE", is_group: false })).toBe("Executive");
    expect(roleOfNode({ designation: "ADMIN", is_group: false })).toBe("Admin");
  });

  it("matches the whole designation, so a longer one with a role word in it is not that role", () => {
    expect(roleOfNode({ designation: "Woreda Administrator", is_group: false })).toBe("DA");
    expect(roleOfNode({ designation: "Admin Assistant", is_group: false })).toBe("DA");
    expect(roleOfNode({ designation: "Supervisor of Executives", is_group: true })).toBe("Supervisor");
    expect(roleOfNode({ designation: "Executive Supervisor", is_group: false })).toBe("DA");
  });

  it("shows a designation the roles do not cover as it is, and finds it in a search", () => {
    const [head] = treeFromApi(node({ name: "z", designation: "Zone Head", is_group: true }));
    expect([head!.role, roleLabel(head!)]).toEqual(["Supervisor", "Zone Head"]);
    expect(employeeMatches(head!, "zone head")).toBe(true);
    const [sup] = treeFromApi(node({ name: "s", designation: "Supervisor", is_group: true }));
    expect(roleLabel(sup!)).toBe("Supervisor");
  });

  it("names the most specific level", () => {
    expect(placeOfNode({ region: "ET04", zone: null, woreda: null, kebele: null })).toBe("ET04");
    expect(placeOfNode({ region: "ET04", zone: "ET0401", woreda: null, kebele: null }, { ET0401: "West Shewa" })).toBe("West Shewa zone");
    expect(placeOfNode({ region: null, zone: null, woreda: null, kebele: null })).toBe("");
  });
});

describe("findSelfId", () => {
  it("finds the signed-in user's node by login, ignoring case", () => {
    expect(findSelfId(treeFromApi(TREE), ["DA2.TEST@da.local"])).toBe("da2.test@da.local");
    expect(findSelfId(treeFromApi(TREE), [null, undefined, "nobody@x"])).toBeNull();
    expect(findSelfId([], ["da2.test@da.local"])).toBeNull();
  });
});
