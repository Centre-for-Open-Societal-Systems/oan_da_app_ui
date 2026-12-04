"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { matchesQuery, searchPlaceholder } from "@/lib/search";
import { EmptyState } from "./EmptyState";
import { SearchInput } from "./SearchInput";
import { TablePagination, TotalBadge, usePagination } from "./TablePagination";

export interface Column<T> {
  key: string;
  header: ReactNode;
  cell: (row: T, index: number) => ReactNode;
  className?: string;
  align?: "left" | "center" | "right";
}

interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  /** Loading / empty / error states — every list surface defines all three (NFR: Feedback states). */
  state?: "ready" | "loading" | "error";
  emptyTitle?: string;
  emptyHint?: string;
  onRetry?: () => void;
  onRowClick?: (row: T) => void;
  minWidth?: string;
  selectedKey?: string | null;
  /** Extra classes for a row, e.g. to highlight one that needs attention. */
  rowClassName?: (row: T) => string | undefined;
  /** Adds a search box above the table that matches any value in a row (for tables with no toolbar search of their own). */
  searchable?: boolean;
  searchPlaceholder?: string;
  /** Heading shown on the left of the search row; the search box then sits on the right in the same line. */
  title?: ReactNode;
  /** Noun for the pagination footer, e.g. "agents" (defaults to "records"). */
  itemLabel?: string;
  /** Set false for tiny fixed lists that should not page. */
  paginate?: boolean;
  /**
   * False when the screen shows the TotalBadge beside its own heading: the footer then reads "Showing [10] per page".
   * A table with a `title` shows the badge beside it by itself.
   */
  showTotal?: boolean;
  tableClassName?: string;
}

const ALIGN = { left: "text-left", center: "text-center", right: "text-right" };

// Generic bordered table used by the registry / queue screens. Header + zebra-free rows match FarmersTable.
export function DataTable<T>({ columns, rows, rowKey, state = "ready", emptyTitle = "Nothing to show", emptyHint, onRetry, onRowClick, minWidth = "900px", selectedKey, rowClassName, searchable, searchPlaceholder: placeholderOverride, title, itemLabel = "records", paginate = true, showTotal = true, tableClassName }: DataTableProps<T>) {
  const isClassMinWidth = typeof minWidth === "string" && (minWidth.startsWith("min-w") || minWidth.startsWith("w-"));
  const [query, setQuery] = useState("");
  const visibleRows = searchable ? rows.filter((row) => matchesQuery(query, row)) : rows;
  const isFiltered = !!searchable && query.trim() !== "";
  const { pageRows, paginationProps } = usePagination(visibleRows);
  const shownRows = paginate ? pageRows : visibleRows;
  // The total sits beside the title when the table has one and pages; the footer then does not repeat it.
  const titleBadge = !!title && paginate && showTotal && state === "ready" && visibleRows.length > 0;
  const heading = titleBadge ? (
    <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-2.5">
      {title}
      <TotalBadge total={visibleRows.length} itemLabel={itemLabel} />
    </div>
  ) : (
    title
  );

  return (
    <>
    {searchable && title && (
      <div className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">{heading}</div>
        <div className="flex flex-col gap-2 sm:flex-row-reverse sm:items-center">
          <SearchInput value={query} onChange={setQuery} placeholder={placeholderOverride ?? searchPlaceholder(columns.map((c) => c.header))} />
          {isFiltered && <span className="whitespace-nowrap text-[12.5px] text-muted">{visibleRows.length} of {rows.length} rows</span>}
        </div>
      </div>
    )}
    {searchable && !title && (
      <div className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <SearchInput value={query} onChange={setQuery} placeholder={placeholderOverride ?? searchPlaceholder(columns.map((c) => c.header))} />
        {isFiltered && <span className="text-[12.5px] text-muted">{visibleRows.length} of {rows.length} rows</span>}
      </div>
    )}
    {!searchable && title && <div className="px-4 py-3">{heading}</div>}
    <div className="overflow-x-auto min-w-0 max-w-full">
      <table
        className={cn("w-full border-collapse text-left", isClassMinWidth && minWidth, tableClassName)}
        style={!isClassMinWidth && minWidth ? { minWidth } : undefined}
      >
        <thead>
          <tr className="border-y border-line bg-surface text-[13.5px] sm:text-[14px] font-semibold text-slate-500">
            {columns.map((c) => (
              <th key={c.key} className={cn("whitespace-nowrap px-3 sm:px-4 py-3 font-semibold", ALIGN[c.align ?? "left"], c.className)}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="text-[13.5px] sm:text-[14px] text-slate-700">
          {state === "loading" &&
            // Fixed placeholder rows that never reorder, so the index is a stable key here.
            [0, 1, 2, 3, 4].map((i) => (
              <tr key={i} className="border-b border-line-soft">
                {columns.map((c) => (
                  <td key={c.key} className="px-4 py-4">
                    <span className="block h-3.5 w-3/4 animate-pulse rounded bg-slate-200" />
                  </td>
                ))}
              </tr>
            ))}
          {state === "error" && (
            <tr>
              <td colSpan={columns.length} className="px-4 py-6">
                <EmptyState tone="error" title="Couldn't load this list" hint="The service did not respond. Retry in a moment." actionLabel={onRetry ? "Retry" : undefined} onAction={onRetry} />
              </td>
            </tr>
          )}
          {state === "ready" && visibleRows.length === 0 && (
            <tr>
              <td colSpan={columns.length} className="px-4 py-6">
                <EmptyState
                  title={isFiltered ? `No rows match “${query.trim()}”` : emptyTitle}
                  hint={isFiltered ? "Try a different word, ID or number." : emptyHint}
                />
              </td>
            </tr>
          )}
          {state === "ready" &&
            shownRows.map((row, index) => {
              const key = rowKey(row);
              return (
                <tr
                  key={key}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={cn(
                    "border-b border-line-soft transition-colors last:border-b-0 hover:bg-surface",
                    onRowClick && "cursor-pointer",
                    selectedKey === key && "bg-brand-wash",
                    rowClassName?.(row),
                  )}
                >
                  {columns.map((c) => (
                    <td key={c.key} className={cn("px-3 sm:px-4 py-3 sm:py-3.5 align-middle", ALIGN[c.align ?? "left"], c.className)}>
                      {c.cell(row, index)}
                    </td>
                  ))}
                </tr>
              );
            })}
        </tbody>
      </table>
    </div>
    {paginate && state === "ready" && visibleRows.length > 0 && <TablePagination {...paginationProps} itemLabel={itemLabel} showTotal={showTotal && !titleBadge} />}
    </>
  );
}
