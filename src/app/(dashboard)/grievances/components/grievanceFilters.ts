import type { GrievanceSortBy, ListGrievancesParams } from "@/features/grievances";

// The Grievances table's filters, search and order as GET /grievances takes them. Every one of them is applied by the
// Grievance Service, so each change reads the list again.

/** Category, status and location as the filter menus hold them (a set per field; empty = all). */
export interface GrievanceFilters {
  [key: string]: Set<string>;
  category: Set<string>;
  status: Set<string>;
  location: Set<string>;
}

export const NO_GRIEVANCE_FILTERS: GrievanceFilters = { category: new Set(), status: new Set(), location: new Set() };

/** The submitted-on window ("2026-12-20"; "" = open ended). */
export interface DateRange {
  from: string;
  to: string;
}

export const NO_DATE_RANGE: DateRange = { from: "", to: "" };

export interface GrievanceSort {
  by: GrievanceSortBy;
  order: "asc" | "desc";
}

/** Date submitted, newest first: the order the list opens in. */
export const DEFAULT_GRIEVANCE_SORT: GrievanceSort = { by: "creation", order: "desc" };

/**
 * The API takes one value per filter, while the menus tick several: the value ticked last stays (a Set keeps the
 * order its values were added in), so picking another one replaces the one before.
 */
export function latestOnly(selection: Set<string>): Set<string> {
  if (selection.size <= 1) return selection;
  return new Set([[...selection].at(-1)!]);
}

/** Each filter narrowed to its one value. */
export function singleValued(filters: Partial<GrievanceFilters>): GrievanceFilters {
  return {
    category: latestOnly(filters.category ?? new Set()),
    status: latestOnly(filters.status ?? new Set()),
    location: latestOnly(filters.location ?? new Set()),
  };
}

const first = (selection: Set<string>) => [...selection][0] || undefined;

/** A Farmer-ID as the registry writes it, e.g. "FR-7578273763". */
const FARMER_ID = /^FR-[0-9A-Za-z]+$/i;

/**
 * The filters, search text and order as the request's parameters. A search text that is a Farmer-ID is sent as
 * farmer_id (an exact match on the farmer the grievance was raised for); any other text as search, which the service
 * matches against the subject, the ticket number and the submitter's name.
 */
export function toListParams(filters: GrievanceFilters, range: DateRange, sort: GrievanceSort, searchText: string): ListGrievancesParams {
  const text = searchText.trim();
  return {
    status: first(filters.status),
    category: first(filters.category),
    location: first(filters.location),
    fromDate: range.from || undefined,
    toDate: range.to || undefined,
    ...(FARMER_ID.test(text) ? { farmerId: text } : { search: text || undefined }),
    sortBy: sort.by,
    sortOrder: sort.order,
  };
}

/** How many filters are set, for the Advanced Filters button (the date window counts as one). */
export const activeFilterCount = (filters: GrievanceFilters, range: DateRange) =>
  [filters.category, filters.status, filters.location].filter((s) => s.size > 0).length + (range.from || range.to ? 1 : 0);

/** A column header was clicked: the same column flips its order; another one starts newest / A to Z first. */
export function nextSort(current: GrievanceSort, by: GrievanceSortBy): GrievanceSort {
  if (current.by === by) return { by, order: current.order === "asc" ? "desc" : "asc" };
  return { by, order: by === "creation" || by === "modified" ? "desc" : "asc" };
}

export const GRIEVANCES_UNAVAILABLE = "The Grievance Service did not answer. Try again shortly.";

/**
 * What to show for a failed read. The service's own error can be raw JSON (e.g. an authentication failure passed
 * through as text), which is not shown to the user.
 */
export function describeListError(err: unknown): string {
  const message = err instanceof Error ? err.message.trim() : "";
  return !message || message.startsWith("{") || message.startsWith("[") ? GRIEVANCES_UNAVAILABLE : message;
}
