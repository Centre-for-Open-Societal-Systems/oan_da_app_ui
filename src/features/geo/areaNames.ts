import { listKbGeo, type KbGeoLevel } from "@/features/communication";

// Lists carry areas as geo Master Data codes (Region ET04, Zone ET0401, Woreda ET040101, Kebele ET040101…); people
// read names. A code's level and parent follow from its length, so its name is read from the list of its parent.

const GEO_CODE = /^ET\d{2,}$/;
const names = new Map<string, string>();

function levelOf(code: string): { level: KbGeoLevel; parent: string } | null {
  if (!GEO_CODE.test(code)) return null;
  if (code.length === 4) return { level: "region", parent: "ET" };
  if (code.length === 6) return { level: "zone", parent: code.slice(0, 4) };
  if (code.length === 8) return { level: "woreda", parent: code.slice(0, 6) };
  if (code.length > 8) return { level: "kebele", parent: code.slice(0, 8) };
  return null;
}

/** The area's name once loaded (loadAreaNames), else the value as given; empty stays empty. */
export const areaName = (code: string | null | undefined): string => (code ? (names.get(code) ?? code) : "");

/** The name read so far for this code, or undefined when it has not been read (areaName gives the code back then). */
export const knownAreaName = (code: string): string | undefined => names.get(code);

/** True for a code whose name loadAreaNames can read (a geo Master Data code). */
export const isAreaCode = (code: string): boolean => levelOf(code) !== null;

/** How often a list of names is read again when the read fails, and the wait before each try. */
const NAME_READ_TRIES = 3;
const NAME_READ_WAIT_MS = 800;

/** One parent's list, read again when the read fails (a slow or restarting backend), so the names are not left as codes. */
async function readNames(level: KbGeoLevel, parent: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      for (const r of await listKbGeo(level, parent)) names.set(r.code, r.name);
      return;
    } catch (err) {
      if (attempt >= NAME_READ_TRIES) throw err;
      await new Promise((resolve) => setTimeout(resolve, NAME_READ_WAIT_MS * attempt));
    }
  }
}

/**
 * Reads the names of these area codes (one call per parent, cached; a failed read is tried again). Never throws: a
 * name that still cannot be read shows as its code.
 */
export async function loadAreaNames(codes: (string | null | undefined)[]): Promise<void> {
  const lists = new Map<string, { level: KbGeoLevel; parent: string }>();
  for (const code of codes) {
    const at = code && !names.has(code) ? levelOf(code) : null;
    if (at) lists.set(`${at.level}:${at.parent}`, at);
  }
  await Promise.allSettled([...lists.values()].map(({ level, parent }) => readNames(level, parent)));
}
