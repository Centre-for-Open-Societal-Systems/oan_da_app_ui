import { describe, expect, it } from "vitest";
import { applyFilters, EMPTY_FILTERS } from "./filters";
import type { Farmer } from "./types";

describe("farmer Kebele filter", () => {
  const farmer = (kebele: string) => ({ id: kebele, kebele }) as Farmer;

  it("matches the name, or a Master Data name with a sub-code after it, and never a farmer without a Kebele", () => {
    const rows = [farmer("Bako Tibe"), farmer("Bako"), farmer("Gida Kiremu"), farmer(""), farmer("—")];
    expect(applyFilters(rows, { ...EMPTY_FILTERS, kebele: new Set(["Bako Tibe 01"]) }).map((f) => f.kebele)).toEqual(["Bako Tibe"]);
    expect(applyFilters(rows, { ...EMPTY_FILTERS, kebele: new Set(["Gida Kiremu"]) }).map((f) => f.kebele)).toEqual(["Gida Kiremu"]);
  });
});
