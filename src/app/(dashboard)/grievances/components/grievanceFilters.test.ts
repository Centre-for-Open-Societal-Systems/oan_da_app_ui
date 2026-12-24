import { describe, expect, it } from "vitest";
import { activeFilterCount, DEFAULT_GRIEVANCE_SORT, describeListError, GRIEVANCES_UNAVAILABLE, latestOnly, nextSort, NO_DATE_RANGE, NO_GRIEVANCE_FILTERS, singleValued, toListParams } from "./grievanceFilters";

const filters = (over: Partial<Record<"category" | "status" | "location", string[]>> = {}) => ({
  category: new Set(over.category ?? []),
  status: new Set(over.status ?? []),
  location: new Set(over.location ?? []),
});

describe("one value per filter", () => {
  it("keeps the value ticked last", () => {
    expect([...latestOnly(new Set(["Inputs", "Payments"]))]).toEqual(["Payments"]);
    expect([...latestOnly(new Set(["Inputs"]))]).toEqual(["Inputs"]);
    expect(latestOnly(new Set()).size).toBe(0);
  });

  it("narrows every filter, and fills in a missing one as empty", () => {
    const one = singleValued({ category: new Set(["Inputs", "Schemes"]), status: new Set(["In Progress"]) });
    expect([...one.category]).toEqual(["Schemes"]);
    expect([...one.status]).toEqual(["In Progress"]);
    expect(one.location.size).toBe(0);
  });
});

describe("toListParams", () => {
  it("sends nothing but the order when no filter is set", () => {
    expect(toListParams(NO_GRIEVANCE_FILTERS, NO_DATE_RANGE, DEFAULT_GRIEVANCE_SORT, "  ")).toEqual({
      status: undefined,
      category: undefined,
      location: undefined,
      fromDate: undefined,
      toDate: undefined,
      search: undefined,
      sortBy: "creation",
      sortOrder: "desc",
    });
  });

  it("sends each filter, the date window, the search text and the order", () => {
    expect(toListParams(filters({ category: ["Inputs"], status: ["In Progress"], location: ["Lekatit"] }), { from: "2026-12-20", to: "2026-12-23" }, { by: "ticket_number", order: "asc" }, " seed ")).toEqual({
      status: "In Progress",
      category: "Inputs",
      location: "Lekatit",
      fromDate: "2026-12-20",
      toDate: "2026-12-23",
      search: "seed",
      sortBy: "ticket_number",
      sortOrder: "asc",
    });
  });

  it("sends a Farmer-ID typed in the search box as farmer_id, not as search", () => {
    const params = toListParams(NO_GRIEVANCE_FILTERS, NO_DATE_RANGE, DEFAULT_GRIEVANCE_SORT, "FR-7578273763");
    expect(params.farmerId).toBe("FR-7578273763");
    expect("search" in params).toBe(false);
    expect(toListParams(NO_GRIEVANCE_FILTERS, NO_DATE_RANGE, DEFAULT_GRIEVANCE_SORT, "FR 757").search).toBe("FR 757");
  });
});

describe("activeFilterCount", () => {
  it("counts the set filters, the date window as one", () => {
    expect(activeFilterCount(NO_GRIEVANCE_FILTERS, NO_DATE_RANGE)).toBe(0);
    expect(activeFilterCount(filters({ category: ["Inputs"], status: ["In Progress"] }), NO_DATE_RANGE)).toBe(2);
    expect(activeFilterCount(filters({ category: ["Inputs"] }), { from: "2026-12-20", to: "" })).toBe(2);
    expect(activeFilterCount(NO_GRIEVANCE_FILTERS, { from: "2026-12-20", to: "2026-12-23" })).toBe(1);
  });
});

describe("nextSort", () => {
  it("flips the order of the column already sorted", () => {
    expect(nextSort({ by: "creation", order: "desc" }, "creation")).toEqual({ by: "creation", order: "asc" });
    expect(nextSort({ by: "creation", order: "asc" }, "creation")).toEqual({ by: "creation", order: "desc" });
  });

  it("starts another column newest first for dates, A to Z for the rest", () => {
    expect(nextSort({ by: "creation", order: "asc" }, "ticket_number")).toEqual({ by: "ticket_number", order: "asc" });
    expect(nextSort({ by: "ticket_number", order: "asc" }, "creation")).toEqual({ by: "creation", order: "desc" });
  });
});

describe("describeListError", () => {
  it("does not show the service's raw JSON", () => {
    expect(describeListError(new Error('{"message":"Authentication failed","exc_type":"AuthenticationError"} Authentication failed'))).toBe(GRIEVANCES_UNAVAILABLE);
    expect(describeListError(new Error(""))).toBe(GRIEVANCES_UNAVAILABLE);
    expect(describeListError("boom")).toBe(GRIEVANCES_UNAVAILABLE);
  });

  it("keeps a readable message", () => {
    expect(describeListError(new Error("Grievance Service is currently unavailable. Try again shortly."))).toBe("Grievance Service is currently unavailable. Try again shortly.");
  });
});
