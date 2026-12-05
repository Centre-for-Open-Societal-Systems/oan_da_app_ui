"use client";

import { useEffect, useState } from "react";
import { mapWithLimit } from "@/lib/async";
import { logFailedRequest } from "@/lib/devLog";
import { apiFarmerToFarmer, listFarmers } from "./farmersApi";

/** Farmer-ID lookups run at once. */
const NAME_LOOKUP_CONCURRENCY = 4;
/** Rows asked for per lookup: the exact Farmer-ID match is picked from them. */
const NAME_LOOKUP_PAGE_SIZE = 5;
/** Farmers read for a name search; the Farmer-IDs of these are the matches. */
const FARMER_SEARCH_PAGE_SIZE = 100;
/** Wait this long after the last keystroke before searching the Farmer Registry. */
const FARMER_SEARCH_DEBOUNCE_MS = 300;

// Names already looked up this session, by Farmer-ID; null when the registry has no such farmer in scope.
const known = new Map<string, string | null>();

/** The farmer's name for a Farmer-ID ("FR-…") from the Farmer Registry (GET /farmers?search_text=), cached. */
export async function lookupFarmerName(farmerId: string): Promise<string | null> {
  const id = farmerId.trim();
  if (!id) return null;
  if (known.has(id)) return known.get(id) ?? null;
  try {
    const { items } = await listFarmers({ searchText: id, pageSize: NAME_LOOKUP_PAGE_SIZE });
    const row = items.find((f) => f.functional_record_id?.toLowerCase() === id.toLowerCase() || f.internal_record_id === id);
    const name = row ? apiFarmerToFarmer(row).name || null : null;
    known.set(id, name);
    return name;
  } catch (err) {
    logFailedRequest(`Farmer name of ${id}`, err);
    return null; // not cached: asked again next time
  }
}

/**
 * Farmer names for a list of Farmer-IDs (e.g. the grievances on a page): a name, null when none was found, and no
 * entry while it is still being looked up.
 */
export function useFarmerNames(farmerIds: readonly string[]): Record<string, string | null> {
  const key = [...new Set(farmerIds.map((id) => id.trim()).filter(Boolean))].sort().join("|");
  const [names, setNames] = useState<Record<string, string | null>>({});
  useEffect(() => {
    if (!key) return;
    let current = true;
    const ids = key.split("|");
    mapWithLimit(ids, NAME_LOOKUP_CONCURRENCY, async (id) => [id, await lookupFarmerName(id)] as const).then(
      (pairs) => current && setNames((prev) => ({ ...prev, ...Object.fromEntries(pairs) })),
    );
    return () => {
      current = false;
    };
  }, [key]);
  return names;
}

/**
 * The Farmer-IDs (functional "FR-…" and internal UUID) of the farmers whose name or ID matches `query`, from the Farmer
 * Registry (GET /farmers?search_text=), so a list that holds only farmer_id can be searched by farmer name. Null with
 * no query, while searching, or when the search failed. The names found are kept for useFarmerNames.
 */
export function useFarmerIdsMatching(query: string): ReadonlySet<string> | null {
  const search = query.trim();
  const [found, setFound] = useState<{ search: string; ids: ReadonlySet<string> } | null>(null);
  useEffect(() => {
    if (!search) return;
    let current = true;
    const timer = setTimeout(() => {
      listFarmers({ searchText: search, pageSize: FARMER_SEARCH_PAGE_SIZE }).then(
        ({ items }) => {
          const ids = new Set<string>();
          for (const row of items) {
            const name = apiFarmerToFarmer(row).name || null;
            for (const id of [row.functional_record_id, row.internal_record_id]) {
              if (!id) continue;
              ids.add(id.toLowerCase());
              if (!known.has(id)) known.set(id, name);
            }
          }
          if (current) setFound({ search, ids });
        },
        (err: unknown) => logFailedRequest(`Farmer search "${search}"`, err),
      );
    }, FARMER_SEARCH_DEBOUNCE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [search]);
  return search && found?.search === search ? found.ids : null;
}
