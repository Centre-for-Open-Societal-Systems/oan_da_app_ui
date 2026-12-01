import { describe, expect, it } from "vitest";
import { newestFirst } from "./utils";

describe("newestFirst", () => {
  it("puts the latest timestamp first and rows without one last", () => {
    const rows = [{ at: "2026-11-01T09:00:00" }, { at: null }, { at: "2026-11-30T08:00:00" }, { at: "2026-11-15 12:00:00" }];
    expect(newestFirst(rows, (r) => r.at).map((r) => r.at)).toEqual(["2026-11-30T08:00:00", "2026-11-15 12:00:00", "2026-11-01T09:00:00", null]);
  });

  it("orders numbered ids by their number, without changing the input", () => {
    const rows = ["DA-VIS-9", "DA-VIS-12", "DA-VIS-100"];
    expect(newestFirst(rows, (r) => r)).toEqual(["DA-VIS-100", "DA-VIS-12", "DA-VIS-9"]);
    expect(rows).toEqual(["DA-VIS-9", "DA-VIS-12", "DA-VIS-100"]);
  });
});
