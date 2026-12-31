import { describe, expect, it } from "vitest";
import { queryString } from "./query";

describe("queryString", () => {
  it("keeps the order and leaves out undefined, null and empty values", () => {
    expect(queryString({ a: 1, b: undefined, c: "", d: null, e: "x y", f: false })).toBe("?a=1&e=x+y&f=false");
  });

  it("is empty when no value is left", () => {
    expect(queryString({ a: undefined, b: "" })).toBe("");
  });
});
