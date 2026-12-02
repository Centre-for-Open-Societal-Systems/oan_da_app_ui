import { describe, expect, it } from "vitest";
import { areaFilterBy, countAreaFilters, emptyAreaFilter, pruneAreaFilter, toAreaFilter } from "./areaFilters";
import { pickableAreaLevels } from "./areaPreset";

describe("pickableAreaLevels", () => {
  it("gives each role the levels below its own", () => {
    expect(pickableAreaLevels("DA")).toEqual([]);
    expect(pickableAreaLevels("Supervisor")).toEqual(["kebele"]);
    expect(pickableAreaLevels("Executive")).toEqual(["woreda", "kebele"]);
    expect(pickableAreaLevels("Admin")).toEqual(["region", "zone", "woreda", "kebele"]);
    expect(pickableAreaLevels(null)).toEqual(["region", "zone", "woreda", "kebele"]);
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
