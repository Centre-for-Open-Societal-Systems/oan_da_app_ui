import { describe, expect, it } from "vitest";
import { areaFilterOptions } from "./useScopeKebeles";

describe("areaFilterOptions", () => {
  it("lists the Master Data's areas first, then the rows' other areas, with counts", () => {
    const rows = ["Damota", "Kebele 05", "Damota", null, "—", ""];
    expect(areaFilterOptions(rows, ["Damota", "Ifa Jalala"])).toEqual([
      { value: "Damota", label: "Damota", count: 2 },
      { value: "Ifa Jalala", label: "Ifa Jalala", count: 0 },
      { value: "Kebele 05", label: "Kebele 05", count: 1 },
    ]);
  });

  it("still offers the rows' areas when there is no Master Data list (Admin)", () => {
    expect(areaFilterOptions(["B", "A", "B"], []).map((o) => [o.value, o.count])).toEqual([["A", 1], ["B", 2]]);
  });
});
