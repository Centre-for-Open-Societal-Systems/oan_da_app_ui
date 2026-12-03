import { describe, expect, it } from "vitest";
import { applyFilters, EMPTY_FILTERS } from "./filters";
import type { Farmer } from "./types";

describe("farmer Kebele filter", () => {
  const farmer = (kebele: string) => ({ id: kebele, kebele }) as Farmer;

  it("matches the Kebele name exactly", () => {
    const rows = [farmer("Gida"), farmer("Gida Kiremu"), farmer("")];
    expect(applyFilters(rows, { ...EMPTY_FILTERS, kebele: new Set(["Gida Kiremu"]) }).map((f) => f.kebele)).toEqual(["Gida Kiremu"]);
  });
});
