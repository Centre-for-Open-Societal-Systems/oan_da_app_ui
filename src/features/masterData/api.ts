import { authRequest } from "@/features/auth";
import { queryString } from "@/lib/query";

// Master Data through DA Services: GET /da-services/get_master_data. One call for every list it serves: the
// geography (data_type=geo, field_name=<level>, parent=<code>) and the code lists (data_type=attribute,
// field_name=<attribute id>).

export interface MasterDataRequest {
  data_type: "geo" | "attribute";
  /** A geo level (region, zone, woreda, kebele) or an attribute id (DA_EDUCATION_LEVEL). */
  field_name: string;
  /** Geo: the code of the area one level up. */
  parent?: string;
  current_page?: number;
  page_size?: number;
}

/** One row as the route sends it; a caller names the fields it reads. */
export interface MasterDataRow {
  code?: string | null;
  name?: string | null;
  parent?: string | null;
}

const cache = new Map<string, Promise<unknown[]>>();

// The lists change rarely, so a read is kept in this tab's sessionStorage too: a page refresh (or a new tab's first
// visit within the hour) does not read them again.
const STORE_PREFIX = "oan-master-data:";
const STORE_TTL_MS = 60 * 60 * 1000;

function storedRows(path: string): unknown[] | null {
  try {
    const raw = sessionStorage.getItem(STORE_PREFIX + path);
    if (!raw) return null;
    const { at, rows } = JSON.parse(raw) as { at: number; rows: unknown[] };
    return Date.now() - at < STORE_TTL_MS && Array.isArray(rows) ? rows : null;
  } catch {
    return null;
  }
}

function storeRows(path: string, rows: unknown[]): void {
  try {
    sessionStorage.setItem(STORE_PREFIX + path, JSON.stringify({ at: Date.now(), rows }));
  } catch {
    // Storage full or blocked: the list is simply read again on the next page load.
  }
}

/**
 * The request as it is sent and cached. A geo list ignores the paging parameters (page 2 repeats page 1, so one call
 * gets the whole list): they are left out, so every caller of the same list shares one request whatever it passes.
 */
function canonical(request: MasterDataRequest): MasterDataRequest {
  if (request.data_type !== "geo") return { ...request };
  return { data_type: request.data_type, field_name: request.field_name, parent: request.parent };
}

/** Told of every geo list once its rows are read (from the server or this tab's storage): the area names learn them. */
type GeoRowsListener = (list: { level: string; parent: string }, rows: MasterDataRow[]) => void;
const geoListeners = new Set<GeoRowsListener>();

/** Calls `listener` with each geo list read from now on. Returns the function that stops it. */
export function onGeoRows(listener: GeoRowsListener): () => void {
  geoListeners.add(listener);
  return () => geoListeners.delete(listener);
}

function tellGeoRows(request: MasterDataRequest, rows: unknown[]): void {
  if (request.data_type !== "geo") return;
  for (const listener of geoListeners) listener({ level: request.field_name, parent: request.parent ?? "" }, rows as MasterDataRow[]);
}

/**
 * The rows of one Master Data list. Read once per page load and kept for an hour in this tab's sessionStorage (keys
 * starting "oan-master-data:"), so a page refresh does not read the geo lists again. A Master Data change shows once that
 * stored copy is older than the hour in this tab; a new tab reads the list fresh (sessionStorage is per tab), and this tab
 * sees it at once after its keys are removed from sessionStorage. Sign-out does not clear them: the lists are not per user. The same request shares one
 * call. A read that fails rejects and is forgotten, so the next call asks again. The rows are shared: do not change them
 * in place.
 */
export function getMasterData<T = MasterDataRow>(request: MasterDataRequest): Promise<T[]> {
  const path = `/da-services/get_master_data${queryString({ ...canonical(request) })}`;
  let found = cache.get(path) as Promise<T[]> | undefined;
  if (!found) {
    const stored = storedRows(path) as T[] | null;
    if (stored) tellGeoRows(request, stored);
    found = stored
      ? Promise.resolve(stored)
      : authRequest<{ data?: T[] | null }>(path)
          .then((res) => {
            const rows = Array.isArray(res.data) ? res.data : [];
            storeRows(path, rows);
            tellGeoRows(request, rows);
            return rows;
          })
          .catch((err: unknown) => {
            cache.delete(path);
            throw err;
          });
    cache.set(path, found);
  }
  return found;
}

/** For tests: forget every list read so far, in memory and in this tab's storage. */
export function resetMasterData(): void {
  cache.clear();
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const key = sessionStorage.key(i);
      if (key?.startsWith(STORE_PREFIX)) sessionStorage.removeItem(key);
    }
  } catch {
    // No storage: nothing to forget.
  }
}
