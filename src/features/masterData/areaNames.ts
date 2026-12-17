import { getMasterData, onGeoRows, type MasterDataRow } from "./api";

// Server-safe (no React): plain modules and Server Components can import it. @/features/geo re-exports it.
//
// The geo names the screens show, read once per user from GET /me (preloadAreaTree), top-down:
//   1. Region: /me's region when it gives one (no call); else every region under "ET".
//   2. Zone: /me's zone when it gives one (no call); else every zone under each region kept.
//   3. Woreda: /me's woreda when it gives one (no call); else every woreda under each zone kept.
//   4. Kebeles under /me's woreda. A user with no woreda in /me reads a woreda's kebeles when a screen shows that
//      woreda (loadAreaNames with the woreda code next to its kebeles): all of them would be ~1,200 calls.
// Every geo list read anywhere (pickers, filters) adds its rows too. A code is looked up as given, whatever its format
// (ET0101, 140101, 10607101003): Master Data codes do not all follow ET + digits, so no format is assumed and a code's
// level and parent are those of the list it came in.

type GeoLevel = "region" | "zone" | "woreda" | "kebele";
const GEO_LEVELS: GeoLevel[] = ["region", "zone", "woreda", "kebele"];
const isGeoLevel = (v: string): v is GeoLevel => (GEO_LEVELS as string[]).includes(v);

/** The country: the parent the regions are listed under. */
const ROOT = "ET";

/** What a screen shows for an area code that the geo Master Data does not hold. */
export const AREA_NOT_FOUND = "Data Not Found";

/** Where GET /me places the user: each level's area, or null for a level it does not set. */
export type AreaTreeLocation = Partial<Record<GeoLevel, { id: string; name?: string | null } | null>> | null | undefined;

// Some services send the code with its level in front ("kebele-ET140108101008").
const LEVEL_PREFIX = /^(?:region|zone|woreda|kebele)-(?=\S*\d)/i;
// An area value with no digit in it is already a name (some services send names), so it is shown as it is.
const HAS_DIGIT = /\d/;
/** At most this many list reads at once, so a national user's ~146 reads do not flood the backend. */
const PARALLEL = 6;

const names = new Map<string, string>();
const levels = new Map<string, GeoLevel>();
const parents = new Map<string, string>();
/** Woredas whose kebele list has been read. */
const kebeleListsRead = new Set<string>();

let treeKey: string | null = null;
let treeRun: Promise<void> | null = null;
/** True once the user's tree has been read: from then on a code it lacks reads AREA_NOT_FOUND. */
let ready = false;
/** Kebele lists being read: until they end, a code not found yet is shown as it is. */
let pending = 0;
/** A list could not be read: the tree may lack a real area, so a code not found is shown as it is, not AREA_NOT_FOUND. */
let incomplete = false;

let version = 0;
let notifyQueued = false;
const subscribers = new Set<() => void>();

function changed(): void {
  version++;
  if (notifyQueued) return;
  notifyQueued = true;
  // Told after the current work: a list may be read while a component renders.
  queueMicrotask(() => {
    notifyQueued = false;
    for (const s of subscribers) s();
  });
}

/** For useSyncExternalStore: called whenever names are added or the tree becomes ready. */
export function subscribeAreaTree(listener: () => void): () => void {
  subscribers.add(listener);
  return () => subscribers.delete(listener);
}

/** For useSyncExternalStore: changes whenever subscribers are told. */
export const areaTreeVersion = (): number => version;

/** Adds the rows of one geo list (`level` areas under `parent`). */
export function addAreaRows(level: GeoLevel, parent: string, rows: MasterDataRow[]): string[] {
  const codes: string[] = [];
  for (const r of rows) {
    const code = String(r.code ?? "").trim();
    if (!code) continue;
    codes.push(code);
    const name = String(r.name ?? "").trim();
    if (name || !names.has(code)) names.set(code, name || code);
    levels.set(code, level);
    parents.set(code, String(r.parent ?? "").trim() || parent);
  }
  if (level === "kebele") kebeleListsRead.add(parent);
  changed();
  return codes;
}

onGeoRows(({ level, parent }, rows) => {
  if (isGeoLevel(level)) addAreaRows(level, parent, rows);
});

const readList = (level: GeoLevel, parent: string): Promise<string[]> =>
  getMasterData({ data_type: "geo", field_name: level, parent })
    .then((rows) => addAreaRows(level, parent, rows))
    .catch(() => {
      incomplete = true;
      return [];
    });

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/**
 * Reads the user's area tree from their /me location (see the top of this file). Once per location: calling it again
 * for the same location returns the same read. The lists come from getMasterData, so a page refresh within the hour
 * reads them from this tab's storage, not the server. Never throws: a list that cannot be read is skipped.
 */
export function preloadAreaTree(location: AreaTreeLocation): Promise<void> {
  const key = GEO_LEVELS.map((l) => location?.[l]?.id ?? "").join("|");
  if (treeKey === key && treeRun) return treeRun;
  // Another user signed in on this tab: their tree, not the last one's.
  if (treeKey !== null) clearTree();
  treeKey = key;
  ready = false;
  incomplete = false;

  // /me's own areas show at once, before any list is read: their names, levels and the areas above them.
  // A parent is taken from /me only when /me sets the level right above; else the lists say it.
  let above: string | null = ROOT;
  for (const level of GEO_LEVELS) {
    const at = location?.[level];
    if (!at?.id) {
      above = null;
      continue;
    }
    if (at.name?.trim()) names.set(at.id, at.name.trim());
    levels.set(at.id, level);
    if (above) parents.set(at.id, above);
    above = at.id;
  }
  changed();

  const run = (async () => {
    let under = [ROOT];
    for (const level of GEO_LEVELS) {
      if (under.length === 0) break;
      // Kebeles: only under /me's woreda (see the top of this file).
      if (level === "kebele" && !location?.woreda?.id) break;
      // A level /me gives is taken from /me as it is (its name is in already): no list is read for it.
      const own = location?.[level]?.id;
      if (own && level !== "kebele") {
        under = [own];
        continue;
      }
      const lists = await mapLimit(under, PARALLEL, (parent) => readList(level, parent));
      under = lists.flat();
    }
  })().finally(() => {
    if (treeKey === key) {
      ready = true;
      changed();
    }
  });
  treeRun = run;
  return run;
}

/** Reads the kebele lists of these woredas (those of the user's tree that are not read yet). */
async function loadKebelesOf(woredas: string[]): Promise<void> {
  const todo = [...new Set(woredas)].filter((w) => levels.get(w) === "woreda" && !kebeleListsRead.has(w));
  if (todo.length === 0) return;
  pending++;
  changed();
  try {
    await mapLimit(todo, PARALLEL, (w) => readList("kebele", w));
  } finally {
    pending--;
    changed();
  }
}

/** The code a value carries ("kebele-ET0101" → "ET0101"). */
const bareCode = (value: string): string => value.trim().replace(LEVEL_PREFIX, "");

/**
 * The area's name. A code the user's tree (or a list read since) holds reads its name; once the tree is read, a code it
 * lacks reads AREA_NOT_FOUND. Until then the value stays as given, and so does a value that is already a name. Empty
 * stays empty.
 */
export const areaName = (value: string | null | undefined): string => {
  if (!value) return "";
  const code = bareCode(value);
  const found = names.get(code);
  if (found) return found;
  return ready && pending === 0 && !incomplete && HAS_DIGIT.test(code) ? AREA_NOT_FOUND : value;
};

/**
 * Waits for the user's area tree, then reads the kebele lists of any woreda among `codes`: pass a kebele's woreda next
 * to it, since a kebele code does not say which woreda it is in. Never throws.
 */
export async function loadAreaNames(codes: (string | null | undefined)[]): Promise<void> {
  if (treeRun) await treeRun;
  await loadKebelesOf(codes.filter((c): c is string => !!c).map(bareCode));
}

/**
 * The area and the areas above it, by level, as the lists read so far place it (Woreda ET010701 → its zone and
 * region). Empty for a code no list read so far holds.
 */
export function areaAncestors(code: string | null | undefined): Partial<Record<GeoLevel, string>> {
  const out: Partial<Record<GeoLevel, string>> = {};
  let at = code ? bareCode(code) : "";
  for (let i = 0; at && at !== ROOT && i < GEO_LEVELS.length; i++) {
    const level = levels.get(at);
    if (!level || out[level]) break;
    out[level] = at;
    at = parents.get(at) ?? "";
  }
  return out;
}

function clearTree(): void {
  names.clear();
  levels.clear();
  parents.clear();
  kebeleListsRead.clear();
  ready = false;
  pending = 0;
  incomplete = false;
}

/** For tests and sign-out: forget the tree and every name read so far. */
export function resetAreaNames(): void {
  clearTree();
  treeKey = null;
  treeRun = null;
  changed();
}
