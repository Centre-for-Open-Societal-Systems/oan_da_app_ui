"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { PAGE_SIZES } from "./TablePagination";

const SEARCH_DEBOUNCE_MS = 400;

/** One page as a list API returns it. */
export interface ServerPage<T> {
  rows: T[];
  /** Rows across all pages. */
  total: number;
  /** Page count as the server reports it; worked out from total when absent. */
  totalPages?: number;
}

interface ServerPaginationOptions<T> {
  /** Reads one page. Called again whenever the search text, page, page size or `filterKey` changes. */
  load: (request: { searchText: string; page: number; pageSize: number }) => Promise<ServerPage<T>>;
  /** The server-side filters as a string (e.g. useAreaFilter's filterKey): a change reads page 1 again. */
  filterKey?: string;
  /** The message shown for a failed read. */
  describeError?: (err: unknown) => string;
  initialPageSize?: number;
}

/**
 * Search and paging that run on the server, for a table: the search box is debounced (one request per pause in
 * typing), a new search or filter goes back to page 1, and a response that arrives after the request has changed is
 * dropped. The server-side twin of usePagination; spread `paginationProps` into TablePagination.
 */
export function useServerPagination<T>({ load, filterKey = "", describeError, initialPageSize = PAGE_SIZES[0] }: ServerPaginationOptions<T>) {
  const [query, setQuery] = useState("");
  const [searchText, setSearchText] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(initialPageSize);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; rows: T[]; total: number; totalPages?: number; error: string | null } | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearchText(query);
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query]);

  // A new filter starts at page 1 (state adjusted during render, so no request goes out for the old page).
  const [lastFilterKey, setLastFilterKey] = useState(filterKey);
  if (filterKey !== lastFilterKey) {
    setLastFilterKey(filterKey);
    setPage(1);
  }

  // The latest `load` and `describeError`, so callers need not memoise them; `filterKey` says when to read again.
  const latest = useRef({ load, describeError });
  useEffect(() => {
    latest.current = { load, describeError };
  });

  const key = `${searchText}|${page}|${pageSize}|${filterKey}|${attempt}`;
  useEffect(() => {
    let current = true;
    latest.current
      .load({ searchText, page, pageSize })
      .then(({ rows, total, totalPages }) => current && setLoaded({ key, rows, total, totalPages, error: null }))
      .catch((err: unknown) => {
        if (!current) return;
        const describe = latest.current.describeError;
        setLoaded({ key, rows: [], total: 0, error: describe ? describe(err) : err instanceof Error ? err.message : "Could not load the list." });
      });
    return () => {
      current = false;
    };
    // key stands for searchText, page, pageSize, filterKey and attempt.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const loading = loaded === null || loaded.key !== key;
  const rows = useMemo(() => (loading || !loaded ? [] : loaded.rows), [loading, loaded]);

  return {
    /** The search box's value and setter (debounced into `searchText`). */
    query,
    setQuery,
    /** The search text the rows were asked for. */
    searchText,
    /** The page on screen; empty while a page is being read. */
    rows,
    loading,
    /** True once a first response (rows or an error) has arrived. */
    ready: loaded !== null,
    /** Of the last response: the total stays on screen while the next page loads. */
    total: loaded?.total ?? 0,
    error: loaded?.error ?? null,
    page,
    pageSize,
    retry: () => setAttempt((n) => n + 1),
    paginationProps: {
      page,
      pageSize,
      total: loaded?.total ?? 0,
      totalPages: loaded?.totalPages || undefined,
      onPageChange: setPage,
      onPageSizeChange: (size: number) => {
        setPageSize(size);
        setPage(1);
      },
    },
  };
}
