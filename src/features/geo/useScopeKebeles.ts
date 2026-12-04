import { useEffect, useMemo, useState } from "react";
import { listKbGeo, type KbGeo } from "@/features/communication";
import { useAuthStore } from "@/store/useAuthStore";
import { fixedAreaCodes } from "./areaFilters";
import type { AreaLevel } from "./areaPreset";

const PARENT: Record<AreaLevel, AreaLevel | null> = { region: null, zone: "region", woreda: "zone", kebele: "woreda" };

/**
 * How to read every area of `level` in the user's own area: the parents to list it under (one call each) and, when
 * the user's nearest area is two levels up, the level between to walk first. Null when the list would be country-wide
 * below Region (an Admin's Woredas or Kebeles), which is too long to read.
 */
function plan(level: AreaLevel, own: Partial<Record<AreaLevel, string>>): { from: string; via: AreaLevel | null } | null {
  if (level === "region") return { from: "ET", via: null };
  const parent = PARENT[level]!;
  if (own[parent]) return { from: own[parent], via: null };
  // One level further up: e.g. a Zone user's Kebeles are those of every Woreda in their Zone.
  const grand = PARENT[parent];
  if (grand && own[grand]) return { from: own[grand], via: parent };
  return null;
}

/**
 * Every area of `level` in the signed-in user's own area, from the geo Master Data (get_master_data), for filter
 * dropdowns: all Kebeles of the user's Woreda, all Woredas of their Zone, all Zones of their Region, every Region. The
 * user's area is where GET /me places them, whatever their role. One level further up is walked too (a Zone user's
 * Kebeles: every Woreda of their Zone). Null while loading; empty when the user has no area to read it under (a
 * country-level user's Woredas and Kebeles).
 */
export function useScopeAreas(level: AreaLevel): KbGeo[] | null {
  // The user's own area as GET /me places them (not their role): the same rule as useAreaFilter.
  const location = useAuthStore((s) => s.profile?.location);
  const own = useMemo(() => fixedAreaCodes(location), [location]);
  const steps = plan(level, own);
  const key = steps ? `${level}:${steps.from}:${steps.via ?? ""}` : null;
  const [loaded, setLoaded] = useState<{ key: string; areas: KbGeo[] } | null>(null);

  useEffect(() => {
    if (!key || !steps) return;
    let live = true;
    const parents = steps.via ? listKbGeo(steps.via, steps.from).then((rows) => rows.map((r) => r.code)) : Promise.resolve([steps.from]);
    parents
      .then((codes) => Promise.allSettled(codes.map((c) => listKbGeo(level, c))))
      .then((lists) => {
        if (!live) return;
        const areas = lists.flatMap((l) => (l.status === "fulfilled" ? l.value : [])).sort((a, b) => a.name.localeCompare(b.name));
        setLoaded({ key, areas });
      })
      .catch(() => live && setLoaded({ key, areas: [] }));
    return () => {
      live = false;
    };
    // key stands for steps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, level]);

  if (!key) return [];
  return loaded && loaded.key === key ? loaded.areas : null;
}

/** Every Kebele of the signed-in user's Woreda (or Zone), from the geo Master Data; see useScopeAreas. */
export const useScopeKebeles = (): KbGeo[] | null => useScopeAreas("kebele");

/** The names of `level`'s areas in the user's own area, from the geo Master Data only (never the table's values): a filter's order. */
export function useScopeAreaNames(level: AreaLevel): string[] {
  const areas = useScopeAreas(level);
  return [...new Set((areas ?? []).map((a) => a.name))];
}

/**
 * Filter options for an area column: `order` (useScopeAreaNames: the geo Master Data's areas) first, each with how many
 * rows hold it (0 when none), then the areas the rows hold that `order` does not list, sorted. The second part keeps the
 * filter usable when the Master Data list is empty (an Admin, Communications Officer or Super Admin has no area to read
 * it under) or the rows name an area another way. Empty values and "—" are not offered.
 */
export function areaFilterOptions(values: (string | null | undefined)[], order: readonly string[], label?: (v: string) => string): { value: string; label: string; count: number }[] {
  const listed = new Set(order);
  const extra = [...new Set(values.filter((v): v is string => !!v && v.trim() !== "" && v !== "—" && !listed.has(v)))].sort((a, b) => a.localeCompare(b));
  return [...order, ...extra].map((value) => ({ value, label: label ? label(value) : value, count: values.filter((v) => v === value).length }));
}

/** Filter options for an area column: the user's area from the geo Master Data, then the rows' other areas (see areaFilterOptions). */
export function useAreaFilterOptions(level: AreaLevel, values: (string | null | undefined)[]): { value: string; label: string; count: number }[] {
  const order = useScopeAreaNames(level);
  return areaFilterOptions(values, order);
}

/** `fields` with the options of the named keys swapped in (e.g. a Kebele field's options from useAreaFilterOptions). */
export function withFieldOptions<F extends { key: string; options: unknown }>(fields: F[], options: Record<string, F["options"]>): F[] {
  return fields.map((f) => (f.key in options ? { ...f, options: options[f.key] } : f));
}
