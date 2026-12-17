import { getMasterData } from "./api";

type GeoLevel = "region" | "zone" | "woreda" | "kebele";

// Server-safe (no React): plain modules and Server Components can import it. @/features/geo re-exports it.
// Lists carry areas as geo Master Data codes (Region ET04, Zone ET0401, Woreda ET040101, Kebele ET040101…); people
// read names. A code's level and parent follow from its length, so its name is read from the list of its parent.
// Screens show names only: a code that its parent's list does not hold reads AREA_NOT_FOUND, never the code.

/** What a screen shows for a geo code that the geo Master Data does not hold. */
export const AREA_NOT_FOUND = "Data Not Found";

const GEO_CODE = /^ET\d{2,}$/;
// Some services send the code with its level in front ("kebele-ET140108101008").
const LEVEL_PREFIX = /^(?:region|zone|woreda|kebele)-(?=ET\d)/i;
const names = new Map<string, string>();
/** The parent lists read so far ("kebele:ET010108"): a code under one of them that is not in it is not found. */
const readLists = new Set<string>();

/** The geo code a value carries ("kebele-ET0101" → "ET0101"), or the value as given when it is no geo code. */
const bareCode = (value: string): string => value.trim().replace(LEVEL_PREFIX, "");

/** Whether a value is a geo Master Data code (with or without its level in front). */
export const isGeoCode = (value: string | null | undefined): boolean => !!value && GEO_CODE.test(bareCode(value));

function levelOf(code: string): { level: GeoLevel; parent: string } | null {
  if (!GEO_CODE.test(code)) return null;
  if (code.length === 4) return { level: "region", parent: "ET" };
  if (code.length === 6) return { level: "zone", parent: code.slice(0, 4) };
  if (code.length === 8) return { level: "woreda", parent: code.slice(0, 6) };
  if (code.length > 8) return { level: "kebele", parent: code.slice(0, 8) };
  return null;
}

const listKey = ({ level, parent }: { level: GeoLevel; parent: string }) => `${level}:${parent}`;

/**
 * The area's name once loaded (loadAreaNames). A geo code its parent's list does not hold reads AREA_NOT_FOUND; a code
 * not read yet (or whose list could not be read) stays as given, and so does a value that is no code (a name). Empty
 * stays empty.
 */
export const areaName = (value: string | null | undefined): string => {
  if (!value) return "";
  const code = bareCode(value);
  const found = names.get(code);
  if (found) return found;
  const at = levelOf(code);
  return at && readLists.has(listKey(at)) ? AREA_NOT_FOUND : value;
};

/** Reads the names of these area codes (one call per parent, cached). Never throws: an unread name shows as its code. */
export async function loadAreaNames(codes: (string | null | undefined)[]): Promise<void> {
  const lists = new Map<string, { level: GeoLevel; parent: string }>();
  for (const value of codes) {
    const code = value ? bareCode(value) : "";
    const at = code && !names.has(code) ? levelOf(code) : null;
    if (at && !readLists.has(listKey(at))) lists.set(listKey(at), at);
  }
  await Promise.allSettled(
    [...lists.entries()].map(([key, { level, parent }]) =>
      getMasterData({ data_type: "geo", field_name: level, parent }).then((rows) => {
        for (const r of rows) if (r.code) names.set(String(r.code), r.name || String(r.code));
        readLists.add(key);
      }),
    ),
  );
}

/** For tests: forget every name read so far. */
export function resetAreaNames(): void {
  names.clear();
  readLists.clear();
}
