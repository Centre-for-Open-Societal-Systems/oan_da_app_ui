import { describe, expect, it } from "vitest";
import { farmerStanding } from "./data";

describe("farmerStanding", () => {
  const task = { answered: ["FR-1", "rec-2"], declined: ["FR-3"] };

  it("stops a farmer who answered or declined, by either of their ids (DA-675)", () => {
    expect(farmerStanding(task, ["FR-1", "rec-1"])).toBe("answered");
    expect(farmerStanding(task, ["FR-2", "rec-2"])).toBe("answered");
    expect(farmerStanding(task, ["FR-3", undefined])).toBe("declined");
    expect(farmerStanding(task, ["FR-4", "rec-4"])).toBeNull();
  });

  it("says declined when a farmer is in both lists, and reads an older survey without declined[]", () => {
    expect(farmerStanding({ answered: ["FR-3"], declined: ["FR-3"] }, ["FR-3"])).toBe("declined");
    expect(farmerStanding({ answered: ["FR-1"] }, ["FR-1"])).toBe("answered");
    expect(farmerStanding(null, ["FR-1"])).toBeNull();
  });
});
