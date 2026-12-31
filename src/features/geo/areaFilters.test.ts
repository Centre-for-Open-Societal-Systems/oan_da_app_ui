import { beforeEach, describe, expect, it } from "vitest";
import {
  areaFilterBy,
  areaFilterFields,
  countAreaFilters,
  emptyAreaFilter,
  filterableAreaLevels,
  fixedAreaCodes,
  parentCodesFor,
  pruneAreaFilter,
  toAreaFilter,
} from "./areaFilters";
import { seedAreaTree } from "./areaTree.fixture";

// The area tree places each code under its parent (as the geo Master Data lists do).
beforeEach(() => seedAreaTree(["ET01010203", "ET01010204", "ET010103", "ET01010901", "ET04010101", "ET0402", "ET0101"]));

const at = (id: string) => ({ id, name: id });

describe("filterableAreaLevels", () => {
  it("gives every level below the deepest one /me sets", () => {
    expect(filterableAreaLevels({ region: at("ET01"), zone: at("ET0101"), woreda: at("ET010102"), kebele: at("ET01010203") })).toEqual([]);
    expect(filterableAreaLevels({ region: at("ET01"), zone: at("ET0101"), woreda: at("ET010102"), kebele: null })).toEqual(["kebele"]);
    expect(filterableAreaLevels({ region: at("ET01"), zone: at("ET0101"), woreda: null, kebele: null })).toEqual(["woreda", "kebele"]);
    expect(filterableAreaLevels({ region: null, zone: null, woreda: null, kebele: null })).toEqual(["region", "zone", "woreda", "kebele"]);
    expect(filterableAreaLevels(undefined)).toEqual(["region", "zone", "woreda", "kebele"]);
  });

  it("follows the location, not the role: a node at Region level gets a Zone filter", () => {
    expect(filterableAreaLevels({ region: at("ET04"), zone: null, woreda: null, kebele: null })).toEqual(["zone", "woreda", "kebele"]);
  });

  it("counts from the deepest level set, even with a gap above it", () => {
    expect(filterableAreaLevels({ region: null, zone: null, woreda: at("ET040101"), kebele: null })).toEqual(["kebele"]);
  });
});

describe("fixedAreaCodes", () => {
  it("holds the levels /me sets and fills a gap above from the code", () => {
    expect(fixedAreaCodes({ region: at("ET04"), zone: null, woreda: at("ET040101"), kebele: null })).toEqual({ region: "ET04", zone: "ET0401", woreda: "ET040101" });
    expect(fixedAreaCodes({ region: null, zone: null, woreda: null, kebele: null })).toEqual({});
    expect(fixedAreaCodes(null)).toEqual({});
  });
});

describe("parentCodesFor", () => {
  const none = emptyAreaFilter();

  it("lists the Regions under the country", () => {
    expect(parentCodesFor("region", none, {}, {})).toEqual(["ET"]);
  });

  it("lists a level under what is chosen one level up, before the user's own area", () => {
    const chosen = { ...none, woreda: new Set(["ET010103", "ET010102"]) };
    expect(parentCodesFor("kebele", chosen, { zone: "ET0101" }, {})).toEqual(["ET010102", "ET010103"]);
  });

  it("lists a level under the user's own area when nothing is chosen above", () => {
    expect(parentCodesFor("kebele", none, { region: "ET01", zone: "ET0101", woreda: "ET010102" }, {})).toEqual(["ET010102"]);
  });

  it("walks the level above when that list is narrow: the Kebeles of every Woreda of the user's Zone", () => {
    const fixed = { region: "ET01", zone: "ET0101" };
    expect(parentCodesFor("kebele", none, fixed, { woreda: null })).toBeNull();
    expect(parentCodesFor("kebele", none, fixed, { woreda: ["ET010101", "ET010102"] })).toEqual(["ET010101", "ET010102"]);
    // The same for a Region an Admin has chosen: its Woredas, across its Zones.
    expect(parentCodesFor("woreda", { ...none, region: new Set(["ET04"]) }, {}, { zone: ["ET0401", "ET0402"] })).toEqual(["ET0401", "ET0402"]);
  });

  it("asks for the level above when the list would be country-wide", () => {
    expect(parentCodesFor("zone", none, {}, { region: ["ET01", "ET04"] })).toEqual([]);
    expect(parentCodesFor("kebele", { ...none, region: new Set(["ET04"]) }, {}, { woreda: ["ET040101"] })).toEqual([]);
  });
});

describe("areaFilterFields", () => {
  const areas = [{ code: "ET01010203", name: "Damota" }];

  it("lists the areas as options, by code", () => {
    const [kebele] = areaFilterFields(["kebele"], emptyAreaFilter(), { kebele: { areas, needsParent: false } });
    expect(kebele).toMatchObject({ key: "kebele", label: "Kebele", allLabel: "All kebeles", placeholder: "All", options: [{ value: "ET01010203", label: "Damota" }] });
    expect(kebele.emptyText).toBeUndefined();
    expect(kebele.hint).toBeUndefined();
  });

  it("says why a level has no options", () => {
    const fields = areaFilterFields(["woreda", "kebele"], emptyAreaFilter(), { woreda: { areas: null, needsParent: false }, kebele: { areas: [], needsParent: true } });
    expect(fields[0]).toMatchObject({ placeholder: "Loading…", emptyText: "Loading…", options: [] });
    expect(fields[1]).toMatchObject({ placeholder: "Choose a Woreda first", emptyText: "Choose a Woreda first", options: [] });
  });

  it("hints that a level narrows several areas chosen above it", () => {
    const chosen = { ...emptyAreaFilter(), woreda: new Set(["ET010102", "ET010103"]), kebele: new Set(["ET01010203"]) };
    const [, kebele] = areaFilterFields(["woreda", "kebele"], chosen, { kebele: { areas, needsParent: false } });
    expect(kebele.hint).toBe("Only the chosen kebeles are listed: a Woreda with none chosen here is left out.");
    const one = { ...chosen, woreda: new Set(["ET010102"]) };
    expect(areaFilterFields(["woreda", "kebele"], one, { kebele: { areas, needsParent: false } })[1].hint).toBeUndefined();
  });
});

describe("area filters", () => {
  it("reads a drawer selection, ignoring the keys that are not levels", () => {
    const filter = toAreaFilter({ kebele: new Set(["ET01010203"]), status: new Set(["Active"]) });
    expect([...filter.kebele]).toEqual(["ET01010203"]);
    expect(filter.region.size + filter.zone.size + filter.woreda.size).toBe(0);
    expect(Object.keys(filter)).toEqual(["region", "zone", "woreda", "kebele"]);
  });

  it("drops the areas outside a level chosen above them", () => {
    const pruned = pruneAreaFilter({
      ...emptyAreaFilter(),
      woreda: new Set(["ET010102"]),
      kebele: new Set(["ET01010203", "ET01010901"]),
    });
    expect([...pruned.kebele]).toEqual(["ET01010203"]);
    expect([...pruned.woreda]).toEqual(["ET010102"]);
  });

  it("checks a level against the nearest chosen level above, skipping empty ones", () => {
    const pruned = pruneAreaFilter({
      ...emptyAreaFilter(),
      region: new Set(["ET01"]),
      kebele: new Set(["ET01010203", "ET04010101"]),
    });
    expect([...pruned.kebele]).toEqual(["ET01010203"]);
  });

  it("keeps everything when nothing is chosen above", () => {
    const pruned = pruneAreaFilter({ ...emptyAreaFilter(), kebele: new Set(["ET01010203", "ET04010101"]) });
    expect(pruned.kebele.size).toBe(2);
  });

  it("sends the chosen levels as codes and nothing when all is chosen", () => {
    expect(areaFilterBy(emptyAreaFilter())).toEqual({});
    const chosen = { ...emptyAreaFilter(), woreda: new Set(["ET010102"]), kebele: new Set(["ET01010204", "ET01010203"]) };
    expect(areaFilterBy(chosen)).toEqual({ woreda_code: { in: ["ET010102"] }, kebele_code: { in: ["ET01010203", "ET01010204"] } });
    expect(countAreaFilters(chosen)).toBe(2);
  });
});
