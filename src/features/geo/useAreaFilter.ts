import { useEffect, useMemo, useState } from "react";
import { listKbGeo, type KbGeo } from "@/features/communication";
import { useAuthStore } from "@/store/useAuthStore";
import {
  areaFilterBy,
  areaFilterFields,
  countAreaFilters,
  emptyAreaFilter,
  filterableAreaLevels,
  fixedAreaCodes,
  parentCodesFor,
  pruneAreaFilter,
  toAreaFilter,
  type AreaFilterField,
  type AreaFilterSelection,
  type AreaOptions,
} from "./areaFilters";
import type { AreaLevel } from "./areaPreset";

/**
 * The options of each of `levels`, read top-down from the geo Master Data (get_master_data, cached per page): a
 * level's parents come from parentCodesFor, which may need the level above to be read first.
 */
function useAreaOptions(levels: AreaLevel[], selection: AreaFilterSelection, fixed: Partial<Record<AreaLevel, string>>): Partial<Record<AreaLevel, AreaOptions>> {
  // Every list read so far, by "level:parents".
  const [lists, setLists] = useState<Record<string, KbGeo[]>>({});

  const options: Partial<Record<AreaLevel, AreaOptions>> = {};
  const codes: Partial<Record<AreaLevel, string[] | null>> = {};
  const missing: { key: string; level: AreaLevel; parents: string[] }[] = [];
  for (const level of levels) {
    const parents = parentCodesFor(level, selection, fixed, codes);
    const key = parents && parents.length > 0 ? `${level}:${parents.join(",")}` : null;
    const areas = parents === null ? null : key ? (lists[key] ?? null) : [];
    if (key && parents && !lists[key]) missing.push({ key, level, parents });
    codes[level] = areas ? areas.map((a) => a.code) : null;
    options[level] = { areas, needsParent: parents !== null && parents.length === 0 };
  }

  const missingKey = missing.map((m) => m.key).join("|");
  useEffect(() => {
    if (!missingKey) return;
    let live = true;
    for (const { key, level, parents } of missing) {
      // A list that cannot be read is left out, so one failing parent does not empty the filter.
      void Promise.allSettled(parents.map((p) => listKbGeo(level, p))).then((results) => {
        if (!live) return;
        const areas = results.flatMap((r) => (r.status === "fulfilled" ? r.value : [])).sort((a, b) => a.name.localeCompare(b.name));
        setLists((prev) => (prev[key] ? prev : { ...prev, [key]: areas }));
      });
    }
    return () => {
      live = false;
    };
    // missingKey stands for missing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missingKey]);

  return options;
}

/**
 * The area filters of a list the backend filters, for the signed-in user. One standard for every such list:
 *
 * - the levels follow GET /me: every level below the deepest one the user's location sets (see filterableAreaLevels);
 * - the options come from the geo Master Data, under what is chosen one level up or the user's own area;
 * - `filterBy` is what the list API takes as `filter_by`; `filterKey` is the same as a string, to key a request on.
 *
 * Wiring: spread `fields` into the drawer's fields, `drawer` into AdvancedFiltersDrawer, call `openDrawer` /
 * `closeDrawer` with it, and `applyFrom(next)` in its onApply. A column filter uses `field(level)` and `setLevel`.
 * `onChange` runs when the applied filter changes (e.g. to clear the selected rows).
 */
export function useAreaFilter({ onChange }: { onChange?: () => void } = {}) {
  const location = useAuthStore((s) => s.profile?.location);
  const levels = useMemo(() => filterableAreaLevels(location), [location]);
  const fixed = useMemo(() => fixedAreaCodes(location), [location]);

  const [applied, setApplied] = useState<AreaFilterSelection>(emptyAreaFilter);
  // What the open drawer holds, not yet applied; null while it is closed.
  const [draft, setDraft] = useState<AreaFilterSelection | null>(null);
  const shown = draft ?? applied;

  const options = useAreaOptions(levels, shown, fixed);
  const fields: AreaFilterField[] = areaFilterFields(levels, shown, options);

  const filterBy = useMemo(() => areaFilterBy(applied), [applied]);
  const filterKey = useMemo(() => JSON.stringify(filterBy), [filterBy]);

  const apply = (next: AreaFilterSelection) => {
    setApplied(pruneAreaFilter(next));
    onChange?.();
  };

  return {
    /** The levels this user filters by; empty for a user posted to one Kebele. */
    levels,
    fields,
    field: (level: AreaLevel): AreaFilterField | undefined => fields.find((f) => f.key === level),
    applied,
    filterBy,
    filterKey,
    activeCount: countAreaFilters(applied),
    apply,
    /** Applies the area levels of a drawer selection (its other keys are the caller's). */
    applyFrom: (selection: Partial<Record<string, Set<string>>>) => apply(toAreaFilter(selection)),
    /** Sets one level, e.g. from a column filter. */
    setLevel: (level: AreaLevel, next: Set<string>) => apply({ ...applied, [level]: next }),
    openDrawer: () => setDraft(applied),
    closeDrawer: () => setDraft(null),
    /** Props for AdvancedFiltersDrawer: a level follows what is being chosen above it. */
    drawer: {
      normalize: <S extends Record<string, Set<string>>>(next: S): S => ({ ...next, ...pruneAreaFilter(toAreaFilter(next)) }),
      onDraftChange: (next: Record<string, Set<string>>) => setDraft(toAreaFilter(next)),
    },
  };
}
