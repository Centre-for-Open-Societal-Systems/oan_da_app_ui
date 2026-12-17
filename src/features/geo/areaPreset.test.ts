import { beforeEach, describe, expect, it } from "vitest";
import { levelsDownTo, userAreaPreset } from "./areaPreset";
import { seedAreaTree } from "./areaTree.fixture";

// The area tree places each code under its parent (as the geo Master Data lists do).
beforeEach(() => seedAreaTree(["ET04010105"]));

const at = (id: string, name: string) => ({ id, name });
const full = {
  country: at("ET", "Ethiopia"),
  region: at("ET04", "Oromia"),
  zone: at("ET0401", "West Shewa"),
  woreda: at("ET040101", "Bako Tibe"),
  kebele: at("ET04010105", "Lekatit"),
};

describe("userAreaPreset: exactly the levels /me gives", () => {
  it("locks every level /me gives, whatever the role", () => {
    expect(userAreaPreset(full)).toEqual({
      region: { code: "ET04", name: "Oromia" },
      zone: { code: "ET0401", name: "West Shewa" },
      woreda: { code: "ET040101", name: "Bako Tibe" },
      kebele: { code: "ET04010105", name: "Lekatit" },
    });
  });

  it("locks nothing when /me sends no place", () => {
    expect(userAreaPreset(null)).toEqual({});
    expect(userAreaPreset({ region: null, zone: null, woreda: null, kebele: null })).toEqual({});
  });

  it("locks a missing Zone from the Woreda's code (a gap is not an input)", () => {
    expect(userAreaPreset({ region: at("ET04", "Oromia"), zone: null, woreda: at("ET040101", "Bako Tibe"), kebele: null })).toEqual({
      region: { code: "ET04", name: "Oromia" },
      zone: { code: "ET0401", name: "ET0401" },
      woreda: { code: "ET040101", name: "Bako Tibe" },
    });
  });

  it("locks every parent of a Kebele /me gives, from its code", () => {
    expect(userAreaPreset({ region: null, zone: null, woreda: null, kebele: at("ET04010105", "Lekatit") })).toEqual({
      region: { code: "ET04", name: "ET04" },
      zone: { code: "ET0401", name: "ET0401" },
      woreda: { code: "ET040101", name: "ET040101" },
      kebele: { code: "ET04010105", name: "Lekatit" },
    });
  });
});

describe("levelsDownTo", () => {
  it("lists the levels from Region down to the given one", () => {
    expect(levelsDownTo("region")).toEqual(["region"]);
    expect(levelsDownTo("woreda")).toEqual(["region", "zone", "woreda"]);
    expect(levelsDownTo("kebele")).toEqual(["region", "zone", "woreda", "kebele"]);
  });
});
