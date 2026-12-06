"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Rows asked for per read of a searchable dropdown. The lists can be large, so the menu shows the first ones and typing
 * searches the rest on the server, instead of loading everything at once.
 */
export const LAZY_OPTIONS_LIMIT = 50;

/** Wait this long after the last keystroke before searching on the server. */
export const LAZY_SEARCH_DEBOUNCE_MS = 300;

type Request = { key: string; search: string };
/** `request`: the very request it answers, so a failed read is tried again on the next open or keystroke. */
type Result<T> = Request & { items: T[]; error: string | null; request: Request };

/**
 * Options for a searchable Dropdown that are read from the server only once the menu is opened, never before.
 * Pass `onSearch` to the Dropdown: it is called with "" when the menu opens (the first read) and with the typed text
 * after that (debounced). `key` names what the list depends on (e.g. the picked Kebele): when it changes, the options
 * are read again on the next open.
 */
export function useLazyOptions<T>(key: string, load: (search: string) => Promise<T[]>, describeError: (err: unknown) => string) {
  const loadRef = useRef(load);
  const describeRef = useRef(describeError);
  useEffect(() => {
    loadRef.current = load;
    describeRef.current = describeError;
  });

  const [request, setRequest] = useState<Request | null>(null);
  const [result, setResult] = useState<Result<T> | null>(null);

  const onSearch = useCallback((query: string) => setRequest({ key, search: query.trim() }), [key]);

  useEffect(() => {
    if (!request || request.key !== key) return;
    // A list already read is kept; a failed read is kept only for the request that failed (no retry loop), and the
    // next open of the menu (a new request) asks again.
    if (result && result.key === request.key && result.search === request.search && (!result.error || result.request === request)) return;
    let live = true;
    const timer = setTimeout(
      () =>
        loadRef.current(request.search).then(
          (items) => live && setResult({ ...request, items, error: null, request }),
          (err: unknown) => live && setResult({ ...request, items: [], error: describeRef.current(err), request }),
        ),
      request.search ? LAZY_SEARCH_DEBOUNCE_MS : 0,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [request, key, result]);

  const current = result && result.key === key ? result : null;
  const asked = request && request.key === key ? request : null;
  const loading = !!asked && (!current || current.search !== asked.search || (!!current.error && current.request !== asked));
  return { items: current?.items ?? [], error: current?.error ?? null, loading, onSearch };
}
