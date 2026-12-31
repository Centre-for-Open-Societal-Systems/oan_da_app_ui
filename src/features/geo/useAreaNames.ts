import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { AREA_NOT_FOUND, areaName, areaTreeVersion, loadAreaNames, subscribeAreaTree } from "./areaNames";

const serverVersion = () => 0;

/** Re-renders the caller whenever geo names are added or the user's area tree is read (see preloadAreaTree). */
export function useAreaTreeVersion(): number {
  return useSyncExternalStore(subscribeAreaTree, areaTreeVersion, serverVersion);
}

/**
 * code → name for these area codes, from the user's area tree (read once from /me, see preloadAreaTree). Pass a
 * kebele's woreda next to it: a user whose /me has no woreda reads that woreda's kebeles then. A code the tree lacks
 * maps to AREA_NOT_FOUND once this call's names are read; until then it is left out, so a lookup shows the code.
 */
export function useAreaNames(codes: (string | null | undefined)[]): Record<string, string> {
  const key = [...new Set(codes.filter((c): c is string => !!c))].sort((a, b) => a.localeCompare(b)).join(",");
  const version = useAreaTreeVersion();
  // Set once the names of `key` have been read: AREA_NOT_FOUND shows from then on, not while they load.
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
    const read = readKey === key;
    return Object.fromEntries(
      key.split(",").flatMap((c) => {
        const name = areaName(c);
        return name === c || (name === AREA_NOT_FOUND && !read) ? [] : [[c, name]];
      }),
    );
    // version: names added to the tree are taken in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, readKey, version]);
}

const NONE: Record<string, string> = {};

/**
 * A function that shows an area value as people read it: the name of a code ("Data Not Found" when the geo Master Data
 * does not hold it), any other value (a name) as given. For screens that print an area the API sends as it is.
 */
export function useAreaText(values: (string | null | undefined)[]): (value: string | null | undefined) => string {
  const names = useAreaNames(values);
  return useCallback((value: string | null | undefined) => (value ? (names[value] ?? value) : ""), [names]);
}
