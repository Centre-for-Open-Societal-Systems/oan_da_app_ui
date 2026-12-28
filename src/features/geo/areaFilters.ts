// Area (Region > Zone > Woreda > Kebele) filters of a list that the backend filters: which levels the user gets, what
// is chosen, where each level's options are read from, and how the choice is sent. The values are geo Master Data
// codes; the backend checks them against the user's own area. Pure: the hook around it is useAreaFilter.

import { AREA_LABELS, AREA_LEVELS, areaCodesOf, type AreaLevel } from "./areaPreset";

/** The country: the parent the Regions are listed under. */
export const GEO_ROOT = "ET";

const PARENT: Record<AreaLevel, AreaLevel | null> = { region: null, zone: "region", woreda: "zone", kebele: "woreda" };
const PLURAL: Record<AreaLevel, string> = { region: "regions", zone: "zones", woreda: "woredas", kebele: "kebeles" };

/** Where GET /me places the user: each level's area, or null for a level their DA Hierarchy node does not set. */
export type AreaLocation = Partial<Record<AreaLevel, { id: string } | null>> | null | undefined;

/** The chosen codes of each level; an empty set means "all". */
export type AreaFilterSelection = Record<AreaLevel, Set<string>>;

export const emptyAreaFilter = (): AreaFilterSelection => ({ region: new Set(), zone: new Set(), woreda: new Set(), kebele: new Set() });

/** `selection` read as an area filter: the four levels, each a set (a level that is missing is empty). */
export const toAreaFilter = (selection: Partial<Record<string, Set<string>>>): AreaFilterSelection =>
  Object.fromEntries(AREA_LEVELS.map((level) => [level, new Set(selection[level] ?? [])])) as AreaFilterSelection;

/**
 * The levels a user can filter by: every level below the deepest one /me sets. Kebele set: none (one Kebele). Woreda
 * set, Kebele null: Kebele. Region set only: Zone, Woreda and Kebele. Nothing set: all four.
 */
export function filterableAreaLevels(location: AreaLocation): AreaLevel[] {
  let deepest = -1;
  AREA_LEVELS.forEach((level, i) => {
    if (location?.[level]?.id) deepest = i;
  });
  return AREA_LEVELS.slice(deepest + 1);
}

/**
 * The codes of the levels /me sets. A level it leaves out above one it sets is read from that one's code (Woreda
 * ET040101 lies in Zone ET0401 and Region ET04).
 */
export function fixedAreaCodes(location: AreaLocation): Partial<Record<AreaLevel, string>> {
  let out: Partial<Record<AreaLevel, string>> = {};
  for (const level of AREA_LEVELS) {
    const id = location?.[level]?.id;
    if (id) out = { ...areaCodesOf(id), ...out, [level]: id };
  }
  return out;
}

/**
 * The parents whose areas make up the options of `level` (one geo Master Data list each):
 *
 * - what is chosen one level up;
 * - else the user's own area there (`fixed`);
 * - else every area of the level above, when that list is itself narrow, i.e. it sits under something chosen or fixed
 *   (`loaded` holds its codes): an Executive's Kebeles are those of every Woreda of their Zone.
 *
 * Empty when the level above must be chosen first (an Admin's Woredas would otherwise be country-wide); null while
 * the level above is still being read.
 */
export function parentCodesFor(
  level: AreaLevel,
  selection: AreaFilterSelection,
  fixed: Partial<Record<AreaLevel, string>>,
  loaded: Partial<Record<AreaLevel, string[] | null>>,
): string[] | null {
  const parent = PARENT[level];
  if (!parent) return [GEO_ROOT];
  if (selection[parent].size > 0) return [...selection[parent]].sort((a, b) => a.localeCompare(b));
  if (fixed[parent]) return [fixed[parent]];
  const grand = PARENT[parent];
  if (grand && (selection[grand].size > 0 || fixed[grand])) return loaded[parent] ?? null;
  return [];
}

/**
 * The selection without the areas that fall outside a level chosen above them: unticking a Woreda drops its Kebeles.
 * Where an area lies is read from the user's area tree (areaCodesOf), whatever its code looks like.
 */
export function pruneAreaFilter(selection: AreaFilterSelection): AreaFilterSelection {
  const out = emptyAreaFilter();
  let within: string[] = [];
  for (const level of AREA_LEVELS) {
    // A code the tree cannot place (not read yet) is left as chosen.
    const kept = [...selection[level]].filter((code) => {
      if (within.length === 0) return true;
      const above = Object.values(areaCodesOf(code)).filter((c) => c !== code);
      return above.length === 0 || within.some((parent) => above.includes(parent));
    });
    out[level] = new Set(kept);
    if (kept.length > 0) within = kept;
  }
  return out;
}

/** How many levels have something chosen. */
export const countAreaFilters = (selection: AreaFilterSelection): number => AREA_LEVELS.filter((level) => selection[level].size > 0).length;

/**
 * The selection as the `filter_by` of a list API (GET /farmers): `{ woreda_code: { in: [...] }, kebele_code: … }`, the
 * chosen levels only. Empty when nothing is chosen: the backend then applies the user's own area.
 *
 * The backend combines the levels with AND, so a level narrows the one above it: Woredas A and B with a Kebele of A
 * gives that Kebele only (the drawer says so, see areaFilterFields). The level above is still sent, because the
 * backend matches by name and two Woredas can each have a Kebele of the same name.
 */
export function areaFilterBy(selection: AreaFilterSelection): Record<string, { in: string[] }> {
  const out: Record<string, { in: string[] }> = {};
  for (const level of AREA_LEVELS) {
    if (selection[level].size > 0) out[`${level}_code`] = { in: [...selection[level]].sort((a, b) => a.localeCompare(b)) };
  }
  return out;
}

/** The options read for one level: null while loading; `needsParent` when the level above must be chosen first. */
export interface AreaOptions {
  areas: { code: string; name: string }[] | null;
  needsParent: boolean;
}

/** One area filter of a list, in the shape the filter drawer (FilterFieldConfig) and the column filters take. */
export interface AreaFilterField {
  key: AreaLevel;
  label: string;
  allLabel: string;
  placeholder: string;
  options: { value: string; label: string }[];
  /** Why the list is empty, when it is ("Choose a Woreda first"). */
  emptyText?: string;
  /** Shown under the field when it narrows several areas chosen one level up. */
  hint?: string;
  /** Always true: one area per level, picked from a searchable list. */
  single: true;
}

/** The filter fields of `levels`, with their options (values are geo codes), placeholder, empty text and hint. */
export function areaFilterFields(levels: AreaLevel[], selection: AreaFilterSelection, options: Partial<Record<AreaLevel, AreaOptions>>): AreaFilterField[] {
  return levels.map((level) => {
    const { areas = null, needsParent = false } = options[level] ?? {};
    const parent = PARENT[level];
    const chooseParent = needsParent && parent ? `Choose a ${AREA_LABELS[parent]} first` : undefined;
    const narrows = !!parent && selection[parent].size > 1 && selection[level].size > 0;
    return {
      key: level,
      label: AREA_LABELS[level],
      allLabel: `All ${PLURAL[level]}`,
      placeholder: chooseParent ?? (areas === null ? "Loading…" : "All"),
      options: (areas ?? []).map((a) => ({ value: a.code, label: a.name })),
      emptyText: chooseParent ?? (areas === null ? "Loading…" : undefined),
      hint: narrows ? `Only the chosen ${PLURAL[level]} are listed: a ${AREA_LABELS[parent]} with none chosen here is left out.` : undefined,
      single: true,
    };
  });
}
