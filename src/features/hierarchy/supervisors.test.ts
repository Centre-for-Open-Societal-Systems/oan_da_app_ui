import { describe, expect, it } from "vitest";
import type { TeamTreeNode } from "@/features/agents";
import {
  areaOfNode,
  areaParents,
  codesUnder,
  pruneAreas,
  supervisorInAreas,
  supervisorMatchesQuery,
  supervisorRows,
  supervisorTotals,
} from "./supervisors";
import { addAreaRows } from "@/features/masterData";

// The area tree places each code under its parent, as the geo Master Data lists do. Filled when the file loads: some rows
// below are built then.
const area = (level: "region" | "zone" | "woreda" | "kebele", parent: string, ...codes: string[]) => addAreaRows(level, parent, codes.map((code) => ({ code, name: code, parent })));
area("region", "ET", "ET03", "ET04");
area("zone", "ET04", "ET0401");
area("woreda", "ET0401", "ET040101", "ET040102");
area("kebele", "ET040101", "ET04010101", "ET04010102");
area("kebele", "ET040102", "ET04010201");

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

// The unnamed top node, the Administrator, two Supervisors (one with two DAs in kebeles), a DA straight under the admin.
const TREE = node({
  name: "All DA Hierarchy",
  user: null,
  is_group: true,
  reports: [
    node({
      name: "Administrator",
      designation: "Admin",
      is_group: true,
      reports: [
        node({
          name: "sup.demo",
          full_name: "Almaz",
          designation: "Supervisor",
          region: "ET04",
          woreda: "ET040101",
          is_group: true,
          reports: [
            node({ name: "da.demo", designation: "Development Agent", kebele: "ET04010101" }),
            node({ name: "da2.test", designation: "Development Agent", kebele: "ET04010102" }),
          ],
        }),
        node({ name: "sup2.demo", full_name: "Bekele", designation: "Supervisor", region: "ET03", woreda: "ET03-W02" }),
        node({ name: "da5.demo", designation: "Development Agent", kebele: "ET04010201" }),
      ],
    }),
  ],
});

describe("supervisorRows", () => {
  const rows = supervisorRows(TREE);

  it("lists only the Supervisors, with who they report to, their DAs and the areas they cover", () => {
    expect(rows.map((r) => [r.name, r.reportsTo, r.agents, r.directReports])).toEqual([
      ["Almaz", "Administrator", 2, 2],
      ["Bekele", "Administrator", 0, 0],
    ]);
    expect(rows[0]!.area).toEqual({ region: "ET04", zone: "ET0401", woreda: "ET040101" });
    expect(rows[0]!.covers.kebele).toEqual(["ET04010101", "ET04010102"]);
    // A code that is not a geo Master Data code is kept as it is, with nothing derived from it.
    expect(rows[1]!.area).toEqual({ region: "ET03", woreda: "ET03-W02" });
    expect(supervisorRows(null)).toEqual([]);
  });

  it("counts supervisors and their DAs (each DA once) for the tiles", () => {
    expect(supervisorTotals(rows)).toEqual({ supervisors: 2, agents: 2 });
    expect(supervisorTotals(rows.slice(1))).toEqual({ supervisors: 1, agents: 0 });
    expect(supervisorTotals([])).toEqual({ supervisors: 0, agents: 0 });
  });

  it("filters by any level the supervisor or their DAs are in; an empty selection is every area", () => {
    const names = (f: Parameters<typeof supervisorInAreas>[1]) => rows.filter((r) => supervisorInAreas(r, f)).map((r) => r.name);
    expect(names({})).toEqual(["Almaz", "Bekele"]);
    expect(names({ region: new Set(["ET03"]) })).toEqual(["Bekele"]);
    expect(names({ zone: new Set(["ET0401"]), kebele: new Set() })).toEqual(["Almaz"]);
    expect(names({ kebele: new Set(["ET04010102"]) })).toEqual(["Almaz"]);
    expect(names({ region: new Set(["ET04"]), woreda: new Set(["ET03-W02"]) })).toEqual([]);
  });

  it("searches name, user and area names", () => {
    expect(rows.filter((r) => supervisorMatchesQuery(r, "bek")).map((r) => r.name)).toEqual(["Bekele"]);
    expect(rows.filter((r) => supervisorMatchesQuery(r, "gedo", { ET04010101: "Gedo" })).map((r) => r.name)).toEqual(["Almaz"]);
  });
});

describe("areaOfNode", () => {
  it("fills the levels above a geo code and keeps the levels the node sets", () => {
    expect(areaOfNode({ region: null, zone: null, woreda: null, kebele: "ET04010201" })).toEqual({
      region: "ET04",
      zone: "ET0401",
      woreda: "ET040102",
      kebele: "ET04010201",
    });
    expect(areaOfNode({ region: null, zone: null, woreda: null, kebele: null })).toEqual({});
  });
});

describe("cascading area filters", () => {
  const parents = areaParents(TREE);

  it("knows each code's parents from the nodes that hold it", () => {
    expect(parents["ET040101"]).toEqual({ region: "ET04", zone: "ET0401" });
    expect(parents["ET03-W02"]).toEqual({ region: "ET03" });
    expect(areaParents(null)).toEqual({});
  });

  it("lists only the codes under the areas chosen above, any of them", () => {
    const woredas = ["ET040101", "ET040102", "ET03-W02", "ET09-W01"];
    expect(codesUnder("woreda", woredas, {}, parents)).toEqual(woredas);
    expect(codesUnder("woreda", woredas, { region: new Set() }, parents)).toEqual(woredas);
    expect(codesUnder("woreda", woredas, { region: new Set(["ET04"]) }, parents)).toEqual(["ET040101", "ET040102"]);
    expect(codesUnder("woreda", woredas, { region: new Set(["ET03"]) }, parents)).toEqual(["ET03-W02"]);
    expect(codesUnder("woreda", woredas, { region: new Set(["ET03", "ET04"]) }, parents)).toEqual(["ET040101", "ET040102", "ET03-W02"]);
    expect(codesUnder("kebele", ["ET04010101", "ET04010201"], { woreda: new Set(["ET040101"]) }, parents)).toEqual(["ET04010101"]);
  });

  it("drops the areas outside those chosen above them", () => {
    const pruned = pruneAreas({ region: new Set(["ET03"]), woreda: new Set(["ET040101", "ET03-W02"]) }, parents);
    expect(pruned.region).toEqual(new Set(["ET03"]));
    expect(pruned.woreda).toEqual(new Set(["ET03-W02"]));
    expect(pruned.zone.size + pruned.kebele.size).toBe(0);
    expect(pruneAreas({ woreda: new Set(["ET040101"]) }, parents).woreda).toEqual(new Set(["ET040101"]));
  });

  it("filters the supervisors by the areas chosen at each level", () => {
    const rows = supervisorRows(TREE);
    const names = (chosen: Parameters<typeof supervisorInAreas>[1]) => rows.filter((r) => supervisorInAreas(r, chosen)).map((r) => r.name);
    expect(names({})).toEqual(["Almaz", "Bekele"]);
    expect(names({ region: new Set(["ET04"]) })).toEqual(["Almaz"]);
    expect(names({ region: new Set(["ET03", "ET04"]) })).toEqual(["Almaz", "Bekele"]);
    expect(names({ woreda: new Set(["ET03-W02"]) })).toEqual(["Bekele"]);
  });
});
