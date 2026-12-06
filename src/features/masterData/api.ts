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

/**
 * The rows of one Master Data list. Read once per page load: the same request shares one call. A read that fails
 * rejects and is forgotten, so the next call asks again. The rows are shared: do not change them in place.
 */
export function getMasterData<T = MasterDataRow>(request: MasterDataRequest): Promise<T[]> {
  const path = `/da-services/get_master_data${queryString({ ...request })}`;
  let found = cache.get(path) as Promise<T[]> | undefined;
  if (!found) {
    found = authRequest<{ data?: T[] | null }>(path)
      .then((res) => (Array.isArray(res.data) ? res.data : []))
      .catch((err: unknown) => {
        cache.delete(path);
        throw err;
      });
    cache.set(path, found);
  }
  return found;
}

/** For tests: forget every list read so far. */
export function resetMasterData(): void {
  cache.clear();
}
