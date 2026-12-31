"use client";

import { useMemo, useState } from "react";
import { Dropdown } from "@/components/ui/Dropdown";
import { FormField } from "@/components/ui/FormField";
import { useGeoChildren } from "@/features/geo";
import { useAuthStore } from "@/store/useAuthStore";
import { applyLocked, EMPTY_PLAN_AREA, pickPlanArea, type PlanArea } from "./planVisit";
import { visitAreaScope, type PlanAreaScope } from "./planVisitArea";

/**
 * The area of a visit for the signed-in user. The levels /me does not give are the inputs; the levels it gives are the
 * user's own (visitAreaScope), always their own code. `pick` sets a level the user may choose.
 */
export function usePlanArea() {
  const location = useAuthStore((s) => s.profile?.location);
  const scope = useMemo(() => visitAreaScope(location), [location]);
  const [picked, setPicked] = useState<PlanArea>(EMPTY_PLAN_AREA);
  const area = useMemo(() => applyLocked(picked, scope.locked), [picked, scope]);
  const pick = (level: keyof PlanArea, code: string) => setPicked(pickPlanArea(area, level, code));
  return { area, scope, pick };
}

interface PlanAreaFieldsProps {
  /** The area with the locked levels filled in (usePlanArea). */
  area: PlanArea;
  scope: PlanAreaScope;
  onPick: (level: keyof PlanArea, code: string) => void;
}

const LABELS: Record<keyof PlanArea, string> = { region: "Region", zone: "Zone", woreda: "Woreda", kebele: "Kebele" };
const IDS: Record<keyof PlanArea, string> = { region: "visit-region", zone: "visit-zone", woreda: "visit-woreda", kebele: "visit-kebele" };

// The area inputs of a visit: each level under the one before. A level the user owns (locked) shows its own name and
// cannot change; the others list the geo Master Data areas under the level above (a level with no parent picked waits).
export function PlanAreaFields({ area, scope, onPick }: PlanAreaFieldsProps) {
  const { levels, locked } = scope;
  // Geo lists are read only for the levels the user chooses, under the code above them.
  const open = (level: keyof PlanArea) => levels.includes(level) && !locked[level];
  const regions = useGeoChildren("region", open("region") ? ["ET"] : []);
  const zones = useGeoChildren("zone", open("zone") && area.region ? [area.region] : []);
  const woredas = useGeoChildren("woreda", open("woreda") && area.zone ? [area.zone] : []);
  const kebeles = useGeoChildren("kebele", open("kebele") && area.woreda ? [area.woreda] : []);
  const geo: Record<keyof PlanArea, { code: string; name: string }[] | null> = { region: regions, zone: zones, woreda: woredas, kebele: kebeles };
  const parentOf: Record<keyof PlanArea, keyof PlanArea | null> = { region: null, zone: "region", woreda: "zone", kebele: "woreda" };

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {levels.map((level) => {
        const own = locked[level];
        const parent = parentOf[level];
        const waiting = !own && parent !== null && !area[parent];
        const options = own ? [{ value: own.id, label: own.name }] : (geo[level] ?? []).map((a) => ({ value: a.code, label: a.name }));
        const placeholder = own ? own.name : waiting ? `Choose a ${LABELS[parent!].toLowerCase()} first` : `All ${LABELS[level].toLowerCase()}s`;
        return (
          <FormField key={level} label={LABELS[level]} htmlFor={IDS[level]}>
            <Dropdown
              id={IDS[level]}
              searchable={!own}
              disabled={!!own || waiting}
              value={area[level]}
              onChange={(code) => onPick(level, code)}
              options={options}
              placeholder={placeholder}
              searchPlaceholder={`Search ${LABELS[level].toLowerCase()}s…`}
            />
          </FormField>
        );
      })}
    </div>
  );
}
