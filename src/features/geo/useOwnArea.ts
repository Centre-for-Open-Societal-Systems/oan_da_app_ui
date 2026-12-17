"use client";

import { useMemo } from "react";
import { useAuthStore } from "@/store/useAuthStore";
import type { AreaLevel } from "./areaPreset";
import { ownAreaScope } from "./ownArea";
import { useAreaTreeVersion } from "./useAreaNames";

/**
 * The user's own area for a list the backend narrows, from GET /me (ownAreaScope): a level /me sets is fixed to the
 * user's own code, applied to the list and not shown as a filter; the others are filters the user chooses from.
 */
export function useOwnArea() {
  const location = useAuthStore((s) => s.profile?.location);
  // A level /me leaves out is read from the area tree (ownAreaScope): taken again once the tree has it, and the result
  // changes only when the scope does (lists read it in their effects).
  const version = useAreaTreeVersion();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- version: the tree ownAreaScope reads has changed
  const scopeKey = useMemo(() => JSON.stringify(ownAreaScope(location)), [location, version]);
  return useMemo(() => {
    const scope = JSON.parse(scopeKey) as ReturnType<typeof ownAreaScope>;
    const fixed = Object.fromEntries(Object.entries(scope.locked).map(([l, v]) => [l, v.id])) as Partial<Record<AreaLevel, string>>;
    // Names only where /me gives one: a list whose rows carry names matches on these.
    const names = Object.fromEntries(
      Object.keys(scope.locked).filter((l) => location?.[l as AreaLevel]?.name).map((l) => [l, location?.[l as AreaLevel]?.name as string]),
    ) as Partial<Record<AreaLevel, string>>;
    return { levels: scope.levels, fixed, names, isFilter: (level: AreaLevel) => scope.levels.includes(level) };
  }, [scopeKey, location]);
}
