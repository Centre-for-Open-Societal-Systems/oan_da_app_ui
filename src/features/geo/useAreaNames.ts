import { useEffect, useMemo, useState } from "react";
import { useAuthStore } from "@/store/useAuthStore";
import { isAreaCode, knownAreaName, loadAreaNames } from "./areaNames";
import { AREA_LEVELS } from "./areaPreset";

/** Shown in place of a name that is still being read, so the screen never shows the code meanwhile. */
export const AREA_NAME_PENDING = "…";

/**
 * code → name for these geo Master Data codes. A screen shows the name from its first render where it can, and never
 * the code while a name is on its way:
 *
 * - a name read before (this page or an earlier one) is given at once;
 * - the user's own Region, Zone, Woreda and Kebele take the name GET /me gave at sign-in, without a read;
 * - any other code shows AREA_NAME_PENDING until its name is read (one call per parent, cached, tried again on failure).
 *
 * A code whose name cannot be read at all is left out, so a lookup falls back to the code.
 */
export function useAreaNames(codes: (string | null | undefined)[]): Record<string, string> {
  const key = [...new Set(codes.filter((c): c is string => !!c))].sort().join(",");
  const location = useAuthStore((s) => s.profile?.location);
  // The key whose names have been read (or could not be).
  const [readKey, setReadKey] = useState<string | null>(null);

  useEffect(() => {
    if (!key) return;
    let live = true;
    void loadAreaNames(key.split(",")).then(() => live && setReadKey(key));
    return () => {
      live = false;
    };
  }, [key]);

  return useMemo(() => {
    if (!key) return NONE;
    const own: Record<string, string> = {};
    for (const level of AREA_LEVELS) {
      const area = location?.[level];
      if (area?.id && area.name && area.name !== area.id) own[area.id] = area.name;
    }
    const reading = readKey !== key;
    const out: Record<string, string> = {};
    for (const code of key.split(",")) {
      const name = knownAreaName(code) ?? own[code];
      if (name && name !== code) out[code] = name;
      else if (reading && isAreaCode(code)) out[code] = AREA_NAME_PENDING;
    }
    return out;
  }, [key, readKey, location]);
}

const NONE: Record<string, string> = {};
