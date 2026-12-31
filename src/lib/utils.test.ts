import { describe, expect, it } from "vitest";
import { localDateTime, newestFirst, timestampOf } from "./utils";

describe("newestFirst", () => {
  it("puts the latest timestamp first and rows without one last", () => {
    const rows = [{ at: "2026-11-01T09:00:00" }, { at: null }, { at: "2026-11-30T08:00:00" }, { at: "2026-11-15 12:00:00" }];
    expect(newestFirst(rows, (r) => r.at).map((r) => r.at)).toEqual(["2026-11-30T08:00:00", "2026-11-15 12:00:00", "2026-11-01T09:00:00", null]);
  });

  it("compares a space-separated and a T-separated time on the same day as times, not as text", () => {
    // As text, "2026-11-15T09:00" sorts after "2026-11-15 12:00" (T > space), which would put 09:00 first.
    const rows = ["2026-11-15T09:00", "2026-11-15 12:00"];
    expect(newestFirst(rows, (r) => r)).toEqual(["2026-11-15 12:00", "2026-11-15T09:00"]);
  });

  it("honours timezone offsets", () => {
    // 10:00 at +03:00 is 07:00 UTC, earlier than 08:00 UTC.
    const rows = ["2026-11-15T10:00:00+03:00", "2026-11-15T08:00:00Z"];
    expect(newestFirst(rows, (r) => r)).toEqual(["2026-11-15T08:00:00Z", "2026-11-15T10:00:00+03:00"]);
  });

  it("orders a date-only key against a timestamp on a later day", () => {
    expect(newestFirst(["2026-11-14 23:59:59", "2026-11-15"], (r) => r)).toEqual(["2026-11-15", "2026-11-14 23:59:59"]);
  });

  it("orders numbered ids by their number, without changing the input", () => {
    const rows = ["DA-VIS-9", "DA-VIS-12", "DA-VIS-100"];
    expect(newestFirst(rows, (r) => r)).toEqual(["DA-VIS-100", "DA-VIS-12", "DA-VIS-9"]);
    expect(rows).toEqual(["DA-VIS-9", "DA-VIS-12", "DA-VIS-100"]);
  });

  it("keeps rows with equal keys in their order", () => {
    const rows = [{ id: 1, at: "2026-11-15 12:00:00" }, { id: 2, at: "2026-11-15T12:00:00" }];
    expect(newestFirst(rows, (r) => r.at).map((r) => r.id)).toEqual([1, 2]);
  });
});

describe("timestampOf", () => {
  it("reads the backend's and ISO formats alike", () => {
    expect(timestampOf("2026-11-15 12:00:00")).toBe(timestampOf("2026-11-15T12:00:00"));
  });

  it("is null for anything that is not a date", () => {
    expect(timestampOf("DA-VIS-12")).toBeNull();
    expect(timestampOf("May 28, 2026")).toBeNull();
    expect(timestampOf("")).toBeNull();
    expect(timestampOf(null)).toBeNull();
  });
});

describe("localDateTime", () => {
  it("is the local date and time as the backend takes it", () => {
    expect(localDateTime(new Date(2026, 10, 5, 9, 7, 3))).toBe("2026-11-05 09:07:03");
  });
});
