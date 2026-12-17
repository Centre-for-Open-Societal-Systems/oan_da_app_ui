import { useCallback, useEffect, useMemo, useState } from "react";
import { areaName, loadAreaNames } from "./areaNames";

/**
 * code → name for these geo Master Data codes, filled in once their names are read (one call per parent, cached). A
 * code its parent's list does not hold maps to AREA_NOT_FOUND. Codes not read yet (or whose list could not be read)
 * are left out, so a lookup falls back to the code until then. Names already read show at once.
 */
export function useAreaNames(codes: (string | null | undefined)[]): Record<string, string> {
  const key = [...new Set(codes.filter((c): c is string => !!c))].sort().join(",");
  // Bumped once a read ends, so the names are taken again from the cache.
  const [readKey, setReadKey] = useState<string | null>(null);

  useEffect(() => {
    if (!key) return;
    let live = true;
    void loadAreaNames(key.split(",")).then(() => {
      if (live) setReadKey(key);
    });
    return () => {
      live = false;
    };
  }, [key]);

  return useMemo(() => {
    if (!key) return NONE;
    return Object.fromEntries(key.split(",").flatMap((c) => (areaName(c) !== c ? [[c, areaName(c)]] : [])));
    // readKey: the names are taken again once a read of these codes ends.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, readKey]);
}

const NONE: Record<string, string> = {};

/**
 * A function that shows an area value as people read it: the name of a geo code ("Data Not Found" when the geo Master
 * Data does not hold it), any other value (a name) as given. For screens that print an area the API sends as it is.
 */
export function useAreaText(values: (string | null | undefined)[]): (value: string | null | undefined) => string {
  const names = useAreaNames(values);
  return useCallback((value: string | null | undefined) => (value ? (names[value] ?? value) : ""), [names]);
}
