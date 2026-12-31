import { describe, expect, it } from "vitest";
import { hasVisitRange, NO_VISIT_RANGE, visitRangeLabel, visitRangeQuery } from "./visitRange";

describe("visitRangeQuery", () => {
  it("is null when no date is set", () => {
    expect(hasVisitRange(NO_VISIT_RANGE)).toBe(false);
    expect(visitRangeQuery(NO_VISIT_RANGE)).toBeNull();
  });

  it("sends both ends, as the API needs them together", () => {
    expect(visitRangeQuery({ from: "2026-12-02", to: "2026-12-02" })).toEqual({ from: "2026-12-02", to: "2026-12-02" });
    expect(visitRangeQuery({ from: "2026-12-02", to: "2026-12-09" })).toEqual({ from: "2026-12-02", to: "2026-12-09" });
  });

  it("fills an open end with a far date, since one end alone is ignored by the API", () => {
    expect(visitRangeQuery({ from: "2026-12-02", to: "" })).toEqual({ from: "2026-12-02", to: "2999-12-31" });
    expect(visitRangeQuery({ from: "", to: "2026-12-09" })).toEqual({ from: "1970-01-01", to: "2026-12-09" });
  });

  it("puts the earlier day first when the two are the wrong way round", () => {
    expect(visitRangeQuery({ from: "2026-12-09", to: "2026-12-02" })).toEqual({ from: "2026-12-02", to: "2026-12-09" });
  });
});

describe("visitRangeLabel", () => {
  it("names the range for the tiles and the chip", () => {
    expect(visitRangeLabel(NO_VISIT_RANGE)).toBe("");
    expect(visitRangeLabel({ from: "2026-12-02", to: "2026-12-02" })).toBe("2 Dec 2026");
    expect(visitRangeLabel({ from: "2026-12-02", to: "2026-12-09" })).toBe("2 Dec 2026 to 9 Dec 2026");
    expect(visitRangeLabel({ from: "2026-12-02", to: "" })).toBe("from 2 Dec 2026");
    expect(visitRangeLabel({ from: "", to: "2026-12-09" })).toBe("up to 9 Dec 2026");
  });
});
