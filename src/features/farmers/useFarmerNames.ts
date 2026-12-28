"use client";

import { useEffect, useState } from "react";
import { mapWithLimit } from "@/lib/async";
import { logFailedRequest } from "@/lib/devLog";
import { ALL_FARMER_STATUSES, apiFarmerToFarmer, fetchFarmerDetails, listFarmers } from "./farmersApi";

/** Farmer-ID lookups run at once. */
const NAME_LOOKUP_CONCURRENCY = 4;
/** Rows asked for per lookup: the exact Farmer-ID match is picked from them. */
const NAME_LOOKUP_PAGE_SIZE = 5;
/** Farmers read for a name search; the Farmer-IDs of these are the matches. */
const FARMER_SEARCH_PAGE_SIZE = 100;
/** Wait this long after the last keystroke before searching the Farmer Registry. */
const FARMER_SEARCH_DEBOUNCE_MS = 300;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What a lookup finds for a farmer: their name and their Farmer-ID ("FR-…"). */
interface FarmerRef {
  name: string | null;
  functionalId: string | null;
}

// Farmers already looked up this session, by either id (Farmer-ID or internal UUID); null when the registry has no
// such farmer in scope.
const known = new Map<string, FarmerRef | null>();

const remember = (row: { functional_record_id?: string | null; internal_record_id?: string | null }, name: string | null) => {
  const ref: FarmerRef = { name, functionalId: row.functional_record_id || null };
  for (const id of [row.functional_record_id, row.internal_record_id]) if (id && !known.has(id)) known.set(id, ref);
};

/** The farmer for a Farmer-ID ("FR-…") or internal UUID, from the Farmer Registry (GET /farmers?search_text=), cached. */
async function lookupFarmer(farmerId: string): Promise<FarmerRef | null> {
  const id = farmerId.trim();
  if (!id) return null;
  if (known.has(id)) return known.get(id) ?? null;
  try {
    const { items } = await listFarmers({ searchText: id, pageSize: NAME_LOOKUP_PAGE_SIZE, recordStatus: ALL_FARMER_STATUSES });
    const row = items.find((f) => f.functional_record_id?.toLowerCase() === id.toLowerCase() || f.internal_record_id === id);
    if (!row) {
      // An internal UUID the list search does not find (e.g. a farmer outside a DA's own list): the farmer's record
      // itself (GET /farmers/{uuid}/details) names them and gives their Farmer-ID.
      if (UUID.test(id)) {
        const d = await fetchFarmerDetails(id).catch(() => null);
        if (d) {
          const name = d.record_name || [d.first_name, d.middle_name, d.last_name].filter(Boolean).join(" ") || null;
          remember({ functional_record_id: d.functional_record_id, internal_record_id: d.internal_record_id || id }, name);
          if (!known.has(id)) known.set(id, { name, functionalId: d.functional_record_id || null });
          return known.get(id) ?? null;
        }
      }
      known.set(id, null);
      return null;
    }
    remember(row, apiFarmerToFarmer(row).name || null);
    known.set(id, known.get(row.functional_record_id || row.internal_record_id) ?? null);
    return known.get(id) ?? null;
  } catch (err) {
    logFailedRequest(`Farmer ${id}`, err);
    return null; // not cached: asked again next time
  }
}

/** The farmer's name for a Farmer-ID ("FR-…") or internal UUID, from the Farmer Registry, cached. */
export async function lookupFarmerName(farmerId: string): Promise<string | null> {
  return (await lookupFarmer(farmerId))?.name ?? null;
}

/**
 * The Farmer-ID ("FR-…") for each farmer id of a list (e.g. farmer assignments, which store the internal UUID): the
 * Farmer-ID, null when none was found, and no entry while it is still being looked up. An id that already is a
 * Farmer-ID maps to itself without a call.
 */
export function useFarmerFunctionalIds(farmerIds: readonly string[]): Record<string, string | null> {
  const key = [...new Set(farmerIds.map((id) => id.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b)).join("|");
  const [ids, setIds] = useState<Record<string, string | null>>({});
  useEffect(() => {
    if (!key) return;
    let current = true;
    const all = key.split("|");
    const direct = Object.fromEntries(all.filter((id) => /^FR-/i.test(id)).map((id) => [id, id]));
    const todo = all.filter((id) => !/^FR-/i.test(id));
    void mapWithLimit(todo, NAME_LOOKUP_CONCURRENCY, async (id) => [id, (await lookupFarmer(id))?.functionalId ?? null] as const).then(
      (pairs) => current && setIds((prev) => ({ ...prev, ...direct, ...Object.fromEntries(pairs) })),
    );
    return () => {
      current = false;
    };
  }, [key]);
  return ids;
}

/**
 * Farmer names for a list of Farmer-IDs (e.g. the grievances on a page): a name, null when none was found, and no
 * entry while it is still being looked up.
 */
export function useFarmerNames(farmerIds: readonly string[]): Record<string, string | null> {
  const key = [...new Set(farmerIds.map((id) => id.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b)).join("|");
  const [names, setNames] = useState<Record<string, string | null>>({});
  useEffect(() => {
    if (!key) return;
    let current = true;
    const ids = key.split("|");
    void mapWithLimit(ids, NAME_LOOKUP_CONCURRENCY, async (id) => [id, await lookupFarmerName(id)] as const).then(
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
      listFarmers({ searchText: search, pageSize: FARMER_SEARCH_PAGE_SIZE, recordStatus: ALL_FARMER_STATUSES }).then(
        ({ items }) => {
          const ids = new Set<string>();
          for (const row of items) {
            remember(row, apiFarmerToFarmer(row).name || null);
            for (const id of [row.functional_record_id, row.internal_record_id]) if (id) ids.add(id.toLowerCase());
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
