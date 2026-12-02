import { useAuthStore } from "@/store/useAuthStore";
import type { KbGeo } from "@/features/communication";
import { AREA_LABELS, AREA_LEVELS, pickableAreaLevels, type AreaLevel } from "./areaPreset";
import type { AreaFilterSelection } from "./areaFilters";
import { useGeoChildren } from "./useGeoChildren";
import { useScopeAreas } from "./useScopeKebeles";

/** One area filter of a list, in the shape the filter drawer and the column filters take. */
export interface AreaFilterField {
  key: AreaLevel;
  label: string;
  allLabel: string;
  placeholder: string;
  options: { value: string; label: string }[];
}

const PLURAL: Record<AreaLevel, string> = { region: "regions", zone: "zones", woreda: "woredas", kebele: "kebeles" };

/**
 * The area filters the signed-in role gets on a list, with their options from the geo Master Data:
 *
 * - DA: none (one Kebele);
 * - Supervisor: Kebele (of their Woreda);
 * - Executive: Woreda and Kebele (of their Zone);
 * - Admin and the other country-wide roles: Region, Zone, Woreda and Kebele.
 *
 * A level lists the areas under what is chosen one level up in `selection`, or, with nothing chosen there, every area
 * of the user's own area. Where that would be country-wide (an Admin's Woredas) it stays empty until the level above
 * is chosen. Option values are geo codes (see areaFilterBy).
 */
export function useAreaFilterFields(selection: AreaFilterSelection): AreaFilterField[] {
  const role = useAuthStore((s) => s.role);
  const levels = pickableAreaLevels(role);
  const shown = (level: AreaLevel) => levels.includes(level);

  const scope: Record<AreaLevel, KbGeo[] | null> = {
    region: useScopeAreas("region", shown("region")),
    zone: useScopeAreas("zone", shown("zone")),
    woreda: useScopeAreas("woreda", shown("woreda")),
    kebele: useScopeAreas("kebele", shown("kebele")),
  };
  const under: Record<AreaLevel, KbGeo[] | null> = {
    region: null,
    zone: useGeoChildren("zone", shown("zone") ? [...selection.region] : []),
    woreda: useGeoChildren("woreda", shown("woreda") ? [...selection.zone] : []),
    kebele: useGeoChildren("kebele", shown("kebele") ? [...selection.woreda] : []),
  };

  return levels.map((level) => {
    const parent = AREA_LEVELS[AREA_LEVELS.indexOf(level) - 1] as AreaLevel | undefined;
    const narrowed = !!parent && selection[parent].size > 0;
    const areas = narrowed ? under[level] : scope[level];
    const waitsForParent = !narrowed && !!parent && shown(parent) && areas !== null && areas.length === 0;
    return {
      key: level,
      label: AREA_LABELS[level],
      allLabel: `All ${PLURAL[level]}`,
      placeholder: areas === null ? "Loading…" : waitsForParent ? `Choose a ${AREA_LABELS[parent!]} first` : "All",
      options: (areas ?? []).map((a) => ({ value: a.code, label: a.name })),
    };
  });
}
