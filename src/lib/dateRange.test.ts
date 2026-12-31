import { describe, expect, it } from "vitest";
import { NO_DATE_RANGE, dayOf, hasDateRange, inDateRange } from "./dateRange";

describe("dayOf", () => {
  it("reads ISO dates and timestamps", () => {
    expect(dayOf("2026-09-15")).toBe("2026-09-15");
    expect(dayOf("2026-09-15T14:30:00Z")).toBe("2026-09-15");
  });

  it("reads dates as the tables show them", () => {
    expect(dayOf("15 Aug 2026, 10:12")).toBe("2026-08-15");
    expect(dayOf("2 Jan 2026")).toBe("2026-01-02");
    expect(dayOf("10 October 2026")).toBe("2026-10-10");
  });

  it("gives nothing for text without a date", () => {
    expect(dayOf("Awaiting response")).toBe("");
    expect(dayOf("—")).toBe("");
    expect(dayOf("16 Sep")).toBe("");
    expect(dayOf(null)).toBe("");
  });
});

describe("inDateRange", () => {
  it("passes every row when no range is set", () => {
    expect(hasDateRange(NO_DATE_RANGE)).toBe(false);
    expect(inDateRange(NO_DATE_RANGE, "Awaiting response")).toBe(true);
  });

  it("keeps the days inside the range, both ends included", () => {
    const range = { from: "2026-09-10", to: "2026-09-12" };
    expect(inDateRange(range, "10 Sep 2026, 09:45")).toBe(true);
    expect(inDateRange(range, "2026-09-12T23:00:00")).toBe(true);
    expect(inDateRange(range, "09 Sep 2026, 15:02")).toBe(false);
    expect(inDateRange(range, "13 Sep 2026")).toBe(false);
  });

  it("takes an open end", () => {
    expect(inDateRange({ from: "2026-09-10", to: "" }, "2027-01-01")).toBe(true);
    expect(inDateRange({ from: "2026-09-10", to: "" }, "2026-09-09")).toBe(false);
    expect(inDateRange({ from: "", to: "2026-09-10" }, "2026-09-09")).toBe(true);
    expect(inDateRange({ from: "", to: "2026-09-10" }, "2026-09-11")).toBe(false);
  });

  it("drops a row without a date once a range is set", () => {
    expect(inDateRange({ from: "2026-09-10", to: "" }, "Awaiting response")).toBe(false);
  });

  it("keeps a span that overlaps the range", () => {
    const range = { from: "2026-09-10", to: "2026-09-12" };
    expect(inDateRange(range, "2026-09-01", "2026-09-10")).toBe(true);
    expect(inDateRange(range, "2026-09-13", "2026-09-20")).toBe(false);
    // A span with no end is its first day.
    expect(inDateRange(range, "2026-09-11", "")).toBe(true);
  });

  it("reads a range typed the wrong way round", () => {
    expect(inDateRange({ from: "2026-09-12", to: "2026-09-10" }, "2026-09-11")).toBe(true);
  });
});
