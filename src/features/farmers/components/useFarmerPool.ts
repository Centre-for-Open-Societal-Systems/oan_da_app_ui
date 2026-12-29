"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Farmer } from "../types";
import { apiFarmerToFarmer, describeFarmerError, listFarmers } from "../farmersApi";

/**
 * Farmers asked for per page in Plan a Visit's list: the next page is read as the list is scrolled to its end. Smaller
 * than FARMER_PAGE_SIZE, which reads whole lists (the export) and so wants as few calls as it can.
 */
export const FARMER_PICKER_PAGE_SIZE = 10;

/** What one read of the farmer list is for: the Kebele (null: the caller's whole scope) and the search text. */
interface PoolRequest {
  kebele: string | null;
  search: string;
}

interface PoolState extends PoolRequest {
  farmers: Farmer[];
  /** The last page read; 0 before the first one arrives. */
  page: number;
  totalPages: number;
  /** Rows across every page (meta.number_of_items). */
  total: number;
  loading: boolean;
  error: string | null;
}

/** `farmers` with the new page's rows added, each farmer once (a row that moved to the next page is not listed twice). */
export function addPage(farmers: Farmer[], page: Farmer[]): Farmer[] {
  const seen = new Set(farmers.map((f) => f.id));
  return [...farmers, ...page.filter((f) => !seen.has(f.id) && seen.add(f.id))];
}

/**
 * The farmers to pick from in Plan a Visit, read one page (FARMER_PICKER_PAGE_SIZE rows) at a time from GET /farmers: the first
 * page when the Kebele or the search changes, the next one only when `loadMore` is called (the picker calls it when its
 * list is scrolled to the end). The search is the registry's own (search_text: name or Farmer ID), sent only when
 * `searchNow` is called (the Search button, Enter, Clear search): typing in the box reads nothing. A page that comes back
 * for an older Kebele or search is dropped. `enabled` false reads nothing (an officer who has picked no Kebele yet).
 */
export function useFarmerPool(kebele: string | null, enabled: boolean) {
  const [search, setSearch] = useState("");

  const [pool, setPool] = useState<PoolState | null>(null);
  // The request the newest read is for: a page that comes back for another one is dropped.
  const wanted = useRef<PoolRequest | null>(null);

  // Reads page `page` of `request`. The state changes only once the page is in: until then the first page shows as
  // loading because no list for this request is there yet, and a later page because loadMore marked it.
  const read = useCallback((request: PoolRequest, page: number) => {
    wanted.current = request;
    listFarmers({ searchText: request.search, page, pageSize: FARMER_PICKER_PAGE_SIZE, filterBy: request.kebele ? { kebele_code: { eq: request.kebele } } : undefined }).then(
      ({ items, total, totalPages }) => {
        if (wanted.current !== request) return;
        setPool((prev) => ({
          ...request,
          farmers: addPage(page === 1 || !prev ? [] : prev.farmers, items.map(apiFarmerToFarmer)),
          page,
          totalPages,
          total,
          loading: false,
          error: null,
        }));
      },
      (err: unknown) => {
        if (wanted.current !== request) return;
        // The farmers already read stay to pick from; the next scroll (or Try again) asks for the same page again.
        const error = describeFarmerError(err);
        setPool((prev) =>
          page > 1 && prev?.kebele === request.kebele && prev.search === request.search
            ? { ...prev, loading: false, error }
            : { ...request, farmers: [], page: 0, totalPages: 1, total: 0, loading: false, error },
        );
      },
    );
  }, []);

  useEffect(() => {
    if (!enabled) {
      wanted.current = null;
      return;
    }
    read({ kebele, search }, 1);
  }, [enabled, kebele, search, read]);

  const current = enabled && pool && pool.kebele === kebele && pool.search === search ? pool : null;
  const hasMore = !!current && current.page > 0 && current.page < current.totalPages;

  /** Reads the next page, unless one is already on its way or the last one is in. */
  const loadMore = useCallback(() => {
    if (!current || current.loading || !hasMore || !wanted.current) return;
    setPool({ ...current, loading: true, error: null });
    read(wanted.current, current.page + 1);
  }, [current, hasMore, read]);

  /** Asks for the first page again, after it failed: a first page that failed has no list, its error stands in for one. */
  const retry = useCallback(() => {
    if (wanted.current) {
      setPool(null);
      read(wanted.current, 1);
    }
  }, [read]);

  /** Searches `text` (the Search button, Enter; "" lists every farmer again). The same search again reads it again. */
  const searchNow = useCallback(
    (text: string) => {
      const next = text.trim();
      if (next !== search) setSearch(next);
      else if (enabled) {
        // Pressing Search again: the newest list for this search, from page 1.
        setPool(null);
        read({ kebele, search: next }, 1);
      }
    },
    [search, enabled, kebele, read],
  );

  return {
    /** Null while the first page of this Kebele and search is on its way. */
    farmers: current && current.page > 0 ? current.farmers : null,
    total: current?.total ?? 0,
    /** The search the list is for: the text of the last Search, not what is typed now. */
    search: current?.search ?? search,
    /** A page is on its way. */
    loading: !!current?.loading || (enabled && !current),
    hasMore,
    error: current?.error ?? null,
    loadMore: current?.page === 0 ? retry : loadMore,
    searchNow,
  };
}
