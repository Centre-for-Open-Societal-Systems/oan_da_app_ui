import { describe, expect, it } from "vitest";
import type { Farmer } from "../types";
import { addPage } from "./useFarmerPool";

const f = (id: string) => ({ id, name: id }) as Farmer;

describe("addPage", () => {
  it("adds the next page's farmers after the ones already listed", () => {
    expect(addPage([f("a"), f("b")], [f("c"), f("d")]).map((x) => x.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("lists a farmer once when a row moved to the next page", () => {
    expect(addPage([f("a"), f("b")], [f("b"), f("c"), f("c")]).map((x) => x.id)).toEqual(["a", "b", "c"]);
  });

  it("starts a new list from the first page", () => {
    expect(addPage([], [f("x")]).map((x) => x.id)).toEqual(["x"]);
  });
});
