import { describe, expect, it } from "vitest";
import { areaFilterOptions } from "./useScopeKebeles";

describe("areaFilterOptions", () => {
  it("offers only the values the rows hold, with counts; empty and '—' are left out", () => {
    const rows = ["Damota", "Kebele 05", "Damota", null, "—", ""];
    expect(areaFilterOptions(rows)).toEqual([
      { value: "Damota", label: "Damota", count: 2 },
      { value: "Kebele 05", label: "Kebele 05", count: 1 },
    ]);
  });

  it("labels each value with the given name, sorted by that label", () => {
    const names: Record<string, string> = { ET040101: "Damota", ET040102: "Ifa Jalala" };
    expect(areaFilterOptions(["ET040102", "ET040101"], (code) => names[code] ?? code).map((o) => [o.value, o.label])).toEqual([
      ["ET040101", "Damota"],
      ["ET040102", "Ifa Jalala"],
    ]);
  });
});
