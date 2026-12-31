"use client";

import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { useAnchoredPopover } from "./useAnchoredPopover";

export const PAGE_SIZES = [10, 25, 50];

/** Client-side paging over the rows a table is showing (after its search and filters). */
export function usePagination<T>(rows: T[], initialPageSize = PAGE_SIZES[0]) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(initialPageSize);
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  // Filters or search can shrink the list under the current page — clamp instead of showing an empty page.
  const current = Math.min(page, totalPages);
  const pageRows = rows.slice((current - 1) * pageSize, current * pageSize);

  return {
    pageRows,
    paginationProps: {
      page: current,
      pageSize,
      total: rows.length,
      onPageChange: setPage,
      onPageSizeChange: (size: number) => {
        setPageSize(size);
        setPage(1);
      },
    },
  };
}

/** The rows the page shows, 1-based: page 2 of 25 rows at 10 a page is 11–20; an empty list is 0–0. */
export function shownRange(page: number, pageSize: number, total: number): { from: number; to: number } {
  if (total <= 0) return { from: 0, to: 0 };
  const from = Math.min((page - 1) * pageSize + 1, total);
  return { from, to: Math.min(page * pageSize, total) };
}

/** 1 2 3 … 10 at the start, 1 … 4 5 6 … 10 in the middle, 1 … 8 9 10 at the end. */
function pageItems(page: number, totalPages: number): (number | "gap")[] {
  if (totalPages <= 5) return Array.from({ length: totalPages }, (_, i) => i + 1);
  const pages = new Set([1, totalPages, page - 1, page, page + 1]);
  if (page <= 3) [2, 3].forEach((p) => pages.add(p));
  if (page >= totalPages - 2) [totalPages - 2, totalPages - 1].forEach((p) => pages.add(p));
  const sorted = [...pages].filter((p) => p >= 1 && p <= totalPages).sort((a, b) => a - b);
  const items: (number | "gap")[] = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) items.push("gap");
    items.push(p);
  });
  return items;
}

interface TablePaginationProps {
  page: number;
  pageSize: number;
  /** Number of rows across all pages. */
  total: number;
  /** Page count as the server reports it; worked out from total and pageSize when absent. */
  totalPages?: number;
  /** Noun shown after the total, e.g. "farmers". */
  itemLabel: string;
  /**
   * False when the list shows its TotalBadge elsewhere (e.g. beside its title): the footer then reads "Showing [10] per
   * page" and does not repeat the total. Default: the footer names it, "Showing [10] of N items".
   */
  showTotal?: boolean;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  /** The summary above the page buttons at every width, for a list in a narrow column (e.g. the approvals queue). */
  stacked?: boolean;
}

const BOX = "flex h-8 min-w-8 items-center justify-center rounded-lg border px-2.5 text-sm font-semibold transition-all duration-200";

function PageSizeDropdown({
  value,
  options = PAGE_SIZES,
  onChange,
}: {
  value: number;
  options?: number[];
  onChange: (size: number) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({});
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useAnchoredPopover({ open: isOpen, onClose: () => setIsOpen(false), anchorRef: triggerRef, popoverRef: menuRef });

  const toggle = () => {
    if (isOpen) {
      setIsOpen(false);
      return;
    }

    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      const spaceBelow = window.innerHeight - rect.bottom;
      const openUpward = spaceBelow < 140 && rect.top > 140;

      setMenuStyle({
        position: "fixed",
        left: rect.left,
        minWidth: Math.max(rect.width, 68),
        zIndex: 110,
        ...(openUpward
          ? { bottom: window.innerHeight - rect.top + 4 }
          : { top: rect.bottom + 4 }),
      });
    }
    setIsOpen(true);
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={toggle}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label="Rows per page"
        className={cn(
          "inline-flex h-8 items-center justify-between gap-1.5 rounded-md border bg-white px-2.5 text-[12.5px] sm:text-[13px] font-medium text-slate-700 shadow-xs transition-all duration-150 focus:outline-none",
          isOpen
            ? "border-brand-green ring-2 ring-brand-green/20"
            : "border-zinc-200 hover:border-zinc-300 hover:bg-zinc-50/50"
        )}
      >
        <span>{value}</span>
        <svg
          className={cn(
            "h-3.5 w-3.5 text-slate-400 transition-transform duration-200 ease-out",
            isOpen && "rotate-180 text-brand-green"
          )}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>

      {isOpen &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label="Select rows per page"
            style={menuStyle}
            className="animate-dropdown-in overflow-hidden rounded-lg border border-line bg-white p-1 shadow-[0_10px_30px_-5px_rgba(0,0,0,0.18)]"
          >
            {options.map((size) => {
              const isSelected = size === value;
              return (
                <button
                  key={size}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    onChange(size);
                    setIsOpen(false);
                  }}
                  className={cn(
                    "flex w-full items-center justify-between gap-2.5 rounded-md px-2.5 py-1.5 text-left text-xs sm:text-[12.5px] font-medium transition-colors",
                    isSelected
                      ? "bg-brand-wash font-semibold text-brand-green"
                      : "text-slate-700 hover:bg-slate-100/80 hover:text-slate-900"
                  )}
                >
                  <span>{size}</span>
                  {isSelected && (
                    <svg
                      className="h-3.5 w-3.5 shrink-0 text-brand-green"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M20 6L9 17l-5-5" />
                    </svg>
                  )}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
}

/** "Total (30)": the number of rows across all pages, in the green circle, for a table that shows it beside its title. */
export function TotalBadge({ total, itemLabel = "records", className }: { total: number; itemLabel?: string; className?: string }) {
  const count = total.toLocaleString();
  return (
    <span className={cn("inline-flex items-center gap-2 whitespace-nowrap", className)} title={`Total ${itemLabel}`} aria-label={`${count} ${itemLabel} in total`}>
      <span className="text-[12.5px] sm:text-[13px] text-muted">Total</span>
      <span className="flex h-5.5 min-w-5.5 sm:h-6 sm:min-w-6 items-center justify-center rounded-full bg-brand-green px-1.5 text-[11px] sm:text-[12px] font-semibold text-white">{count}</span>
    </span>
  );
}

// Table footer: "Showing 1–10 of N items · [10] per page" on the left, Previous · 1 2 3 … 10 · Next on the right. The
// range is the rows on this page, so a short list reads "Showing 1–6 of 6", never "10 of 6" (DA-520).
export function TablePagination({ page, pageSize, total, totalPages: serverPages, itemLabel, showTotal = true, onPageChange, onPageSizeChange, stacked = false }: TablePaginationProps) {
  const totalPages = Math.max(1, serverPages ?? Math.ceil(total / pageSize));

  // Every list shows its footer (even a single page) so the total and page size are always visible; only an empty list has none.
  if (total === 0) return null;

  return (
        <div className={stacked ? "flex flex-col items-center gap-2.5 border-t border-line px-3.5 py-3" : "flex flex-col gap-2.5 border-t border-line px-3.5 py-3 sm:px-6 sm:py-3.5 min-[480px]:flex-row min-[480px]:items-center min-[480px]:justify-between"}>
          <div className={cn("flex items-center justify-center gap-2 text-[12.5px] sm:text-[13.5px] text-slate-600 whitespace-nowrap", !stacked && "min-[480px]:justify-start")}>
            {showTotal && (
              <span>
                Showing {(() => {
                  const { from, to } = shownRange(Math.min(page, totalPages), pageSize, total);
                  return `${from.toLocaleString()}–${to.toLocaleString()} of ${total.toLocaleString()} ${itemLabel}`;
                })()}
                <span className="mx-1.5 text-subtle" aria-hidden="true">·</span>
              </span>
            )}
            <PageSizeDropdown
              value={pageSize}
              options={PAGE_SIZES}
              onChange={onPageSizeChange}
            />
            <span>per page</span>
          </div>

            <nav className={cn("flex items-center justify-center gap-1.5 shrink-0", !stacked && "min-[480px]:justify-end sm:gap-2")} aria-label="Pagination">
              <button
                type="button"
                onClick={() => onPageChange(page - 1)}
                disabled={page === 1}
                className={cn(BOX, "gap-1.5 border-zinc-200 bg-white px-2.5 sm:px-3 text-slate-700 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:border-line-soft disabled:text-subtle disabled:hover:bg-white text-[12px] sm:text-sm")}
              >
                <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M15 18l-6-6 6-6" />
                </svg>
                <span className={stacked ? "sr-only" : "hidden sm:inline"}>Previous</span>
              </button>

              {pageItems(page, totalPages).map((item, i) =>
                item === "gap" ? (
                  <span key={`gap-${i}`} className={cn(BOX, "border-zinc-200 bg-white text-slate-700 text-xs sm:text-sm")} aria-hidden="true">…</span>
                ) : (
                  <button
                    key={item}
                    type="button"
                    onClick={() => onPageChange(item)}
                    aria-current={page === item ? "page" : undefined}
                    aria-label={`Page ${item}`}
                    className={cn(
                      BOX,
                      "text-xs sm:text-sm",
                      page === item ? "border-brand-green-bright bg-brand-green-bright text-white shadow-md" : "border-transparent text-gray-600 hover:-translate-y-0.5 hover:border-gray-200 hover:bg-white hover:text-brand-green-bright hover:shadow-md",
                    )}
                  >
                    {item}
                  </button>
                ),
              )}

              <button
                type="button"
                onClick={() => onPageChange(page + 1)}
                disabled={page === totalPages}
                className={cn(BOX, "gap-1.5 border-zinc-200 bg-white px-2.5 sm:px-3 text-ink hover:bg-zinc-50 disabled:cursor-not-allowed disabled:border-line-soft disabled:text-subtle disabled:hover:bg-white text-[12px] sm:text-sm")}
              >
                <span className={stacked ? "sr-only" : "hidden sm:inline"}>Next</span>
                <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M9 6l6 6-6 6" />
                </svg>
              </button>
            </nav>
        </div>
        );
}
