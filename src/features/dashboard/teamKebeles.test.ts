import { describe, expect, it } from "vitest";
import { kebeleRowsFromTeam, teamWoredas } from "./teamKebeles";

const AGENTS = [
  { woreda: "ET04-W01", woreda_name: "Bako Tibe", kebele: "ET04-W01-K01", kebele_name: "Bako 01", farmer_count: 120 },
  { woreda: "ET04-W01", woreda_name: "Bako Tibe", kebele: "ET04-W01-K01", kebele_name: "Bako 01", farmer_count: 80 },
  { woreda: "ET04-W01", woreda_name: "Bako Tibe", kebele: "ET04-W01-K03", kebele_name: null, farmer_count: null },
  { woreda: "ET04-W01", woreda_name: "Bako Tibe", kebele: null, farmer_count: 40 },
  { woreda: "ET04-W02", woreda_name: "Adama", kebele: "ET04-W02-K01", kebele_name: "Adama 01", farmer_count: 60 },
];

describe("kebeleRowsFromTeam", () => {
  it("counts each kebele's DAs and their farmers, leaving out a DA with no kebele", () => {
    expect(kebeleRowsFromTeam(AGENTS).map((r) => [r.woredaName, r.name, r.farmers, r.agents])).toEqual([
      ["Adama", "Adama 01", 60, 1],
      ["Bako Tibe", "Bako 01", 200, 2],
      ["Bako Tibe", "ET04-W01-K03", 0, 1],
    ]);
  });

  it("lists every geo kebele of the Woreda, with 0 where no DA is posted", () => {
    const geo = [
      { code: "ET04-W01-K01", name: "Bako 01", parent: "ET04-W01" },
      { code: "ET04-W01-K02", name: "Bako 02", parent: "ET04-W01" },
      { code: "ET04-W01-K03", name: "Dambi Gobu", parent: "ET04-W01" },
    ];
    const rows = kebeleRowsFromTeam(AGENTS.slice(0, 4), geo);
    expect(rows.map((r) => [r.code, r.name, r.woreda, r.farmers, r.agents])).toEqual([
      ["ET04-W01-K01", "Bako 01", "ET04-W01", 200, 2],
      ["ET04-W01-K02", "Bako 02", "ET04-W01", 0, 0],
      ["ET04-W01-K03", "Dambi Gobu", "ET04-W01", 0, 1],
    ]);
    expect(kebeleRowsFromTeam([], geo).map((r) => r.agents)).toEqual([0, 0, 0]);
    expect(kebeleRowsFromTeam([])).toEqual([]);
  });
});

describe("teamWoredas", () => {
  it("joins the API's areas with the DAs' Woredas, once each", () => {
    expect(teamWoredas(["ET04-W01"], AGENTS)).toEqual(["ET04-W01", "ET04-W02"]);
    expect(teamWoredas([], [])).toEqual([]);
  });
});
