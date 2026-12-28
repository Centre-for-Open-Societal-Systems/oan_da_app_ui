"use client";

import { useEffect, useState } from "react";
import { mapWithLimit } from "@/lib/async";
import { logFailedRequest } from "@/lib/devLog";
import { listFarmers } from "./farmersApi";

/** Kebele counts read at once. */
const COUNT_CONCURRENCY = 4;

/** Counts already read this session (or being read), by Kebele code. */
const counts = new Map<string, Promise<number | null>>();

/**
 * The number of farmers in one Kebele, as My Farmers counts them: GET /farmers filtered by kebele_code, one row asked
 * for, its total read. null when the read fails (it is tried again next time).
 */
export function countKebeleFarmers(kebeleCode: string): Promise<number | null> {
  const code = kebeleCode.trim();
  if (!code) return Promise.resolve(null);
  const known = counts.get(code);
  if (known) return known;
  const read = listFarmers({ pageSize: 1, filterBy: { kebele_code: { eq: code } } }).then(
    (page) => page.total,
    (err: unknown) => {
      logFailedRequest(`GET /farmers?kebele_code=${code}`, err);
      counts.delete(code);
      return null;
    },
  );
  counts.set(code, read);
  return read;
}

/**
 * Live farmer counts of the given Kebele codes, keyed by code. A code is missing until its count arrives, and null when
 * the read failed; callers show their own fallback for both.
 */
export function useKebeleFarmerCounts(kebeleCodes: readonly string[]): Record<string, number | null> {
  const key = [...new Set(kebeleCodes.map((c) => c.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b)).join("|");
  const [found, setFound] = useState<Record<string, number | null>>({});
  useEffect(() => {
    if (!key) return;
    let current = true;
    void mapWithLimit(key.split("|"), COUNT_CONCURRENCY, async (code) => [code, await countKebeleFarmers(code)] as const).then(
      (pairs) => current && setFound((prev) => ({ ...prev, ...Object.fromEntries(pairs) })),
    );
    return () => {
      current = false;
    };
  }, [key]);
  return found;
}
