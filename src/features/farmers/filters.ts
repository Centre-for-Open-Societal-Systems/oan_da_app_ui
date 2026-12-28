import type { FilterFieldConfig, FilterSelection } from "@/components/ui/AdvancedFiltersDrawer";
import type { FilterOption } from "@/components/ui/FilterDropdown";
import { FARMER_RECORD_STATUSES, type Farmer, type FarmerActivity, type FarmerStatus } from "./types";

export type { FilterOption };

const ACTIVITY: Record<string, FarmerActivity> = { ACTIVE: "Active", INACTIVE: "Inactive", ARCHIVED: "Archived" };

/**
 * The status a farmer shows: their record_status (ACTIVE → Active, INACTIVE → Inactive, ARCHIVED → Archived). A
 * farmer without one reads from the registration state: an approved farmer is Active, every other one Inactive.
 */
export function farmerActivity(status: FarmerStatus, recordStatus?: string | null): FarmerActivity {
  const known = ACTIVITY[(recordStatus ?? "").trim().toUpperCase()];
  if (known) return known;
  return status === "Verified" ? "Active" : "Inactive";
}

// Option lists (with registry-wide counts) for the column filter dropdowns and the Advanced Filters panel.
export const CROP_OPTIONS: FilterOption[] = [
  { value: "Teff", label: "Teff", count: 482 },
  { value: "Maize", label: "Maize", count: 319 },
  { value: "Wheat", label: "Wheat", count: 206 },
  { value: "Barley", label: "Barley", count: 116 },
  { value: "Haricot bean", label: "Haricot bean", count: 100 },
  { value: "Chili pepper", label: "Chili pepper", count: 61 },
];

export const LIVESTOCK_OPTIONS: FilterOption[] = [
  { value: "Cattle", label: "Cattle", count: 512 },
  { value: "Sheep", label: "Sheep", count: 284 },
  { value: "Goats", label: "Goats", count: 231 },
  { value: "Poultry", label: "Poultry", count: 197 },
];

/** The Status filter: the registry's record_status values, by their code. */
export const STATUS_OPTIONS: FilterOption[] = FARMER_RECORD_STATUSES.map((value) => ({ value, label: ACTIVITY[value] }));

export const EDUCATION_OPTIONS: FilterOption[] = [
  { value: "None", label: "No formal education", count: 512 },
  { value: "Primary", label: "Primary", count: 438 },
  { value: "Secondary", label: "Secondary", count: 254 },
  { value: "Tertiary", label: "Tertiary", count: 80 },
];

// Fields shown in the Advanced Filters drawer on the My Farmers page.
export const FARMER_FILTER_FIELDS: FilterFieldConfig[] = [
  { key: "crop", label: "Crop", allLabel: "All crops", placeholder: "All", options: CROP_OPTIONS },
  { key: "livestock", label: "Livestock", allLabel: "All livestock", placeholder: "All", options: LIVESTOCK_OPTIONS },
  { key: "status", label: "Status", allLabel: "All Status", placeholder: "All Status", options: STATUS_OPTIONS },
  { key: "education", label: "Education", allLabel: "All education levels", placeholder: "All", options: EDUCATION_OPTIONS },
];

/** Column filters: an empty set means "all". */
export interface FarmerFilters extends FilterSelection {
  kebele: Set<string>;
  crop: Set<string>;
  livestock: Set<string>;
  status: Set<string>;
}

export const EMPTY_FILTERS: FarmerFilters = { kebele: new Set(), crop: new Set(), livestock: new Set(), status: new Set() };

export function countActiveFilters(filters: FarmerFilters): number {
  return (Object.keys(filters) as (keyof FarmerFilters)[]).filter((key) => filters[key].size > 0).length;
}

// Kebele options are geo Master Data names, which can carry a sub-code ("Bako Tibe 01") that farmer records do not
// ("Bako Tibe"); the rows' own names are offered as they are. A farmer matches a picked name equal to theirs, or theirs
// followed by a numeric sub-code ("Bako Tibe 01"), so "Bako" does not match "Bako Tibe 01". No Kebele matches nothing.
export const matchesKebele = (farmer: Pick<Farmer, "kebele">, selected: Set<string>) => {
  if (selected.size === 0) return true;
  const k = farmer.kebele?.trim();
  if (!k || k === "—") return false;
  return [...selected].some((value) => value === k || (value.startsWith(`${k} `) && /^\d+$/.test(value.slice(k.length + 1))));
};

export function applyFilters(farmers: Farmer[], filters: FarmerFilters): Farmer[] {
  return farmers.filter(
    (farmer) =>
      matchesKebele(farmer, filters.kebele) &&
      (filters.crop.size === 0 || filters.crop.has(farmer.crop)) &&
      // Status is not checked here: the list asks the backend for it (filter_by.record_status).
      (filters.livestock.size === 0 || filters.livestock.has(farmer.livestock)),
  );
}
