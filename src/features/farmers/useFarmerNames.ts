"use client";

import { useEffect, useState } from "react";
import { mapWithLimit } from "@/lib/async";
import { logFailedRequest } from "@/lib/devLog";
import { apiFarmerToFarmer, listFarmers } from "./farmersApi";

/** Farmer-ID lookups run at once. */
const NAME_LOOKUP_CONCURRENCY = 4;
/** Rows asked for per lookup: the exact Farmer-ID match is picked from them. */
const NAME_LOOKUP_PAGE_SIZE = 5;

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
