"use client";

import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { cn } from "@/lib/utils";
import type { Farmer } from "../types";
import { FarmerAvatar } from "./FarmerAvatar";
import { MAX_BATCH_FARMERS, registryCode } from "./planVisit";
import { SelectedFarmerCard } from "./SelectedFarmerCard";

interface FarmerPickerProps {
  /** The picked farmers, at most MAX_BATCH_FARMERS: one visit is planned for each. */
  selected: Farmer[];
  /** Adds a farmer from the results, or removes them when already picked. */
  onToggle: (farmer: Farmer) => void;
  onRemove: (farmer: Farmer) => void;
  /** True once MAX_BATCH_FARMERS farmers are picked: the results can no longer add one. */
  isFull: boolean;
  matches: Farmer[];
  /** Shown when there are no farmers at all, e.g. "No farmer assigned" or the loading text. */
  emptyText: string;
  query: string;
  /** True once a search ran for the current (non-empty) term — shows the match count. */
  showCount: boolean;
  onClearSearch: () => void;
  /** Batch: the farmer's own visit details (date, time, duration, purpose, location), shown on their card. */
  renderDetails?: (farmer: Farmer) => ReactNode;
  /** Farmers across every page of the list (or of the search). */
  total?: number;
  /** More pages to read: the next one is asked for when the list is scrolled to its end. */
  hasMore?: boolean;
  /** The next page is on its way. */
  loadingMore?: boolean;
  /** Why the next page could not be read; scrolling or Try again asks again. */
  moreError?: string | null;
  /** Reads the next page; after a first page that failed, reads the list again (the Try again under its error). */
  onLoadMore?: () => void;
  /** The searched text's first page is on its way. */
  searching?: boolean;
  /** The list could not be read at all: `emptyText` says why, also with a search typed in. */
  listFailed?: boolean;
}

const spinner = <span aria-hidden="true" className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-line border-t-brand-green" />;

/**
 * The end of the list: "Loading more farmers… 10 of 37" while a page is on its way, the error with Try again, else a
 * marker that asks for the next page as soon as it is scrolled into view (also when it already is, e.g. a short page).
 */
function ListEnd({ count, total, loading, error, onLoadMore, root }: { count: number; total: number; loading: boolean; error: string | null; onLoadMore: () => void; root: RefObject<HTMLUListElement | null> }) {
  const marker = useRef<HTMLLIElement>(null);
  useEffect(() => {
    const at = marker.current;
    if (!at || loading || error) return;
    const watch = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && onLoadMore(), { root: root.current, rootMargin: "40px" });
    watch.observe(at);
    return () => watch.disconnect();
  }, [count, loading, error, onLoadMore, root]);
  const of = total > count ? ` ${count} of ${total}` : "";
  return (
    <li ref={marker} className="border-t border-line-soft bg-surface px-3.5 py-2.5 text-[12.5px] text-muted">
      {error ? (
        <span role="alert" className="flex flex-wrap items-center justify-center gap-2">
          <span className="text-danger">Could not load more farmers. {error}</span>
          <button type="button" onClick={onLoadMore} className="font-semibold text-brand-green hover:underline">
            Try again
          </button>
        </span>
      ) : (
        <span role="status" className="flex items-center justify-center gap-2">
          {loading && spinner}
          {loading ? `Loading more farmers…${of}` : `Scroll for more farmers.${of}`}
        </span>
      )}
    </li>
  );
}

// The picked farmers, then the farmer list (narrowed by the search) with a checkbox per row: tick up to
// MAX_BATCH_FARMERS of them for a batch visit.
export function FarmerPicker({ selected, onToggle, onRemove, isFull, matches, emptyText, query, showCount, onClearSearch, renderDetails, total = 0, hasMore = false, loadingMore = false, moreError = null, onLoadMore, searching = false, listFailed = false }: FarmerPickerProps) {
  const isPicked = (f: Farmer) => selected.some((s) => s.id === f.id);
  const list = useRef<HTMLUListElement>(null);
  const showEnd = !!onLoadMore && (hasMore || loadingMore || !!moreError);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[14px] font-medium text-ink">
          Farmers <span className="text-danger">*</span>
        </p>
        <p className={isFull ? "text-[12.5px] font-medium text-orange-600" : "text-[12.5px] text-muted"} aria-live="polite">
          {selected.length} of {MAX_BATCH_FARMERS} selected · You can select up to {MAX_BATCH_FARMERS} farmers
        </p>
      </div>

      {selected.length > 0 && (
        <ul className="flex flex-col gap-2">
          {selected.map((f) => (
            // Own details only make sense in a batch; a single farmer simply uses the form below.
            <SelectedFarmerCard key={f.id} farmer={f} onRemove={onRemove}>
              {selected.length > 1 && renderDetails ? renderDetails(f) : null}
            </SelectedFarmerCard>
          ))}
        </ul>
      )}

      {matches.length > 0 && (
        <p className={isFull ? "text-[12.5px] font-medium text-orange-600" : "text-[12.5px] text-muted"}>
          {isFull ? `${MAX_BATCH_FARMERS} farmers selected. Untick one to choose another.` : "Tick the farmers to visit. Select more than one to plan a batch visit."}
        </p>
      )}

      {matches.length === 0 && query.trim() && searching ? (
        <p role="status" className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 bg-surface px-4 py-5 text-[14px] text-muted">
          {spinner}
          Searching farmers…
        </p>
      ) : matches.length === 0 && listFailed ? (
        <div role="alert" className="flex flex-col items-center gap-1 rounded-lg border border-dashed border-slate-300 bg-surface px-4 py-5 text-center">
          <p className="text-[14px] font-semibold text-ink">{emptyText}</p>
          {onLoadMore && (
            <button type="button" onClick={onLoadMore} className="mt-1 text-[13px] font-semibold text-brand-green hover:underline">
              Try again
            </button>
          )}
        </div>
      ) : matches.length === 0 && !query.trim() ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-surface px-4 py-5 text-center text-[14px] font-semibold text-ink">{emptyText}</p>
      ) : matches.length === 0 ? (
        <div className="flex flex-col items-center gap-1 rounded-lg border border-dashed border-slate-300 bg-surface px-4 py-5 text-center">
          <p className="text-[14px] font-semibold text-ink">No farmers match &ldquo;{query.trim()}&rdquo;</p>
          <p className="text-[13px] text-muted">Check the spelling, or search by Farmer ID (FR-…).</p>
          <button type="button" onClick={onClearSearch} className="mt-1 text-[13px] font-semibold text-brand-green hover:underline">
            Clear search
          </button>
        </div>
      ) : (
        <ul ref={list} className="max-h-[260px] overflow-y-auto rounded-lg border border-line">
          {showCount && (
            <li className="border-b border-line-soft bg-surface px-3.5 py-2 text-[12.5px] text-muted" aria-live="polite">
              {Math.max(total, matches.length)} farmer{Math.max(total, matches.length) === 1 ? "" : "s"} match &ldquo;{query.trim()}&rdquo;
            </li>
          )}
          {matches.map((f) => {
            const picked = isPicked(f);
            const blocked = !picked && isFull;
            return (
              <li key={f.id} className="border-b border-line-soft last:border-0">
                <button
                  type="button"
                  onClick={() => onToggle(f)}
                  disabled={blocked}
                  aria-pressed={picked}
                  title={blocked ? `You can select up to ${MAX_BATCH_FARMERS} farmers` : undefined}
                  className={cn(
                    "flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent",
                    picked ? "bg-brand-mint hover:bg-brand-mint" : "hover:bg-surface",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded border transition-colors",
                      picked ? "border-brand-green bg-brand-green text-white" : "border-slate-300 bg-white",
                    )}
                  >
                    {picked && (
                      <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round">
                        <path d="M5 13l4 4L19 7" />
                      </svg>
                    )}
                  </span>
                  <FarmerAvatar name={f.name} avatar={f.avatar} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-medium text-ink">{f.name}</span>
                    <span className="block truncate text-[12.5px] text-muted">
                      {registryCode(f)} · {f.kebele} · {f.crop} {f.landHa} ha · {f.livestock} {f.livestockHeads} heads
                    </span>
                  </span>
                  {picked && <span className="shrink-0 text-[12.5px] font-semibold text-brand-green">Selected ✓</span>}
                </button>
              </li>
            );
          })}
          {showEnd && onLoadMore && <ListEnd count={matches.length} total={total} loading={loadingMore} error={moreError} onLoadMore={onLoadMore} root={list} />}
        </ul>
      )}
    </div>
  );
}
