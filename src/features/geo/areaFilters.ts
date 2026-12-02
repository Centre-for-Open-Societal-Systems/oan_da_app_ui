// Area (Region > Zone > Woreda > Kebele) filters of a list that the backend filters: what is chosen, kept consistent,
// and how it is sent. The values are geo Master Data codes; the backend checks them against the user's own area.

import { AREA_LEVELS, type AreaLevel } from "./areaPreset";

const GEO_CODE = /^ET\d+$/;

/** The chosen codes of each level; an empty set means "all". */
export type AreaFilterSelection = Record<AreaLevel, Set<string>>;

export const emptyAreaFilter = (): AreaFilterSelection => ({ region: new Set(), zone: new Set(), woreda: new Set(), kebele: new Set() });

/** `selection` read as an area filter: the four levels, each a set (a level that is missing is empty). */
export const toAreaFilter = (selection: Partial<Record<string, Set<string>>>): AreaFilterSelection =>
  Object.fromEntries(AREA_LEVELS.map((level) => [level, new Set(selection[level] ?? [])])) as AreaFilterSelection;

/**
 * The selection without the areas that fall outside a level chosen above them: unticking a Woreda drops its Kebeles.
 * A code starts with the code of every area it lies in (Kebele ET01010203 is in Woreda ET010102).
 */
export function pruneAreaFilter(selection: AreaFilterSelection): AreaFilterSelection {
  const out = emptyAreaFilter();
  let within: string[] = [];
  for (const level of AREA_LEVELS) {
    // A code that is not a geo Master Data code cannot be placed, so it is left as chosen.
    const kept = [...selection[level]].filter((code) => within.length === 0 || !GEO_CODE.test(code) || within.some((parent) => code.startsWith(parent)));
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
 */
export function areaFilterBy(selection: AreaFilterSelection): Record<string, { in: string[] }> {
  const out: Record<string, { in: string[] }> = {};
  for (const level of AREA_LEVELS) {
    if (selection[level].size > 0) out[`${level}_code`] = { in: [...selection[level]].sort() };
  }
  return out;
}
