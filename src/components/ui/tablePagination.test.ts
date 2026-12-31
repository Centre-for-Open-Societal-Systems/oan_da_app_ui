import { describe, expect, it } from "vitest";
import { shownRange } from "./TablePagination";

describe("shownRange", () => {
  it("names the rows on the page, never more than there are (DA-520)", () => {
    expect(shownRange(1, 10, 6)).toEqual({ from: 1, to: 6 });
    expect(shownRange(1, 10, 25)).toEqual({ from: 1, to: 10 });
    expect(shownRange(3, 10, 25)).toEqual({ from: 21, to: 25 });
    expect(shownRange(1, 10, 0)).toEqual({ from: 0, to: 0 });
  });
});
