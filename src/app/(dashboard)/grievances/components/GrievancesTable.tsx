"use client";

import { useAreaText, useOwnArea } from "@/features/geo";
import { useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { AdvancedFiltersButton } from "@/components/ui/AdvancedFiltersButton";
import { SearchInput } from "@/components/ui/SearchInput";
import { EmptyState } from "@/components/ui/EmptyState";
import { GrievanceActionMenu } from "./GrievanceActionMenu";
import { GrievanceDetailsCell } from "./GrievanceDetailsCell";
import { PersonCell } from "@/components/ui/PersonCell";
import { useFarmerNames } from "@/features/farmers";
import { AdvancedFiltersDrawer, type FilterFieldConfig } from "@/components/ui/AdvancedFiltersDrawer";
import { FilterDropdown, type FilterOption } from "@/components/ui/FilterDropdown";
import { TablePagination } from "@/components/ui/TablePagination";
import { useServerPagination } from "@/components/ui/useServerPagination";
import { fetchGrievanceOptions, fetchGrievanceSummary, grievanceStub, listEveryGrievance, listGrievances, toGrievance, type GrievanceSortBy, type GrievanceSummaryCard } from "@/features/grievances";
import { logFailedRequest } from "@/lib/devLog";
import { GrievanceStatusPill } from "@/features/grievances";
import { GrievanceDetailModal, UploadEvidenceModal, uploadEvidenceDocument } from "@/features/grievances";
import type { Grievance } from "@/features/grievances";
import { GrievanceStats, type GrievanceStatCard } from "./GrievanceStats";
import { RaiseGrievanceButton } from "./RaiseGrievanceButton";
import { ServiceStatusBanner } from "./ServiceStatusBanner";
import { searchPlaceholder } from "@/lib/search";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/store/useAuthStore";
import {
  activeFilterCount,
  DEFAULT_GRIEVANCE_SORT,
  describeListError,
  latestOnly,
  nextSort,
  NO_DATE_RANGE,
  NO_GRIEVANCE_FILTERS,
  singleValued,
  toListParams,
  type DateRange,
  type GrievanceFilters,
  type GrievanceSort,
} from "./grievanceFilters";

// What the service's `search` looks at; a Farmer-ID typed here is sent as farmer_id.
const SEARCH_PLACEHOLDER = searchPlaceholder(["Ticket ID", "Subject", "Submitter", "Farmer-ID"]);

/** The filter menus' lists, read once per (re)load: the service's categories, its statuses and the locations in use. */
interface FilterLists {
  reload: number;
  cards: GrievanceSummaryCard[];
  categories: FilterOption[];
  /** The locations of every ticket the user may see, as the rows carry them (only read for a user who may filter by location). */
  locations: string[];
}

interface SortHeaderProps {
  label: string;
  by: GrievanceSortBy;
  sort: GrievanceSort;
  onSort: (by: GrievanceSortBy) => void;
}

// A column the Grievance Service can sort by: a click sorts by it, a second click flips the order.
function SortHeader({ label, by, sort, onSort }: SortHeaderProps) {
  const active = sort.by === by;
  const direction = active ? (sort.order === "asc" ? "ascending" : "descending") : "not sorted";
  return (
    <button
      type="button"
      onClick={() => onSort(by)}
      title={`Sort by ${label}`}
      aria-label={`${label}, ${direction}. Sort by ${label}`}
      className={cn("inline-flex items-center gap-1 whitespace-nowrap font-semibold transition-colors hover:text-ink", active && "text-ink")}
    >
      {label}
      <svg className={cn("h-3.5 w-3.5 shrink-0 transition-transform", active ? "text-brand-green" : "text-slate-300", active && sort.order === "asc" && "rotate-180")} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 5v14M6 13l6 6 6-6" />
      </svg>
    </button>
  );
}

export function GrievancesTable() {
  // The Location is a Kebele name: where /me fixes the Kebele (a DA), every grievance is in it, so it is no filter.
  const own = useOwnArea();
  const canFilterLocation = own.isFilter("kebele");
  /** The Executive only reads grievances: no Raise Grievance and no Upload Evidence. */
  const readOnly = useAuthStore((st) => st.role) === "Executive";

  // GET /grievances is scoped by the Grievance Service from the caller's token. Search, filters, order and paging are
  // all applied there, so each change reads the list again; nothing is filtered on the page.
  const [reload, setReload] = useState(0);
  const refresh = () => setReload((r) => r + 1);
  const [filters, setFilters] = useState<GrievanceFilters>(NO_GRIEVANCE_FILTERS);
  const [range, setRange] = useState<DateRange>(NO_DATE_RANGE);
  const [sort, setSort] = useState<GrievanceSort>(DEFAULT_GRIEVANCE_SORT);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);

  const list = useServerPagination<Grievance>({
    filterKey: JSON.stringify([[...filters.category], [...filters.status], [...filters.location], range, sort, reload]),
    describeError: describeListError,
    load: async ({ searchText, page, pageSize }) => {
      const res = await listGrievances({ page, pageSize, ...toListParams(filters, range, sort, searchText) });
      setLoadedAt(new Date());
      return { rows: res.items.map(toGrievance), total: res.total };
    },
  });
  const { query, setQuery, searchText, loading, rows: pageRows, error } = list;

  // The filter menus' lists and the stat cards, read with the page and again on Refresh / after a grievance is raised.
  // Each may fail on its own without failing the table: the cards then fall back to the list's total.
  const [lists, setLists] = useState<FilterLists | null>(null);
  useEffect(() => {
    let current = true;
    const failed = <T,>(call: string, empty: T) => (err: unknown) => {
      logFailedRequest(call, err);
      return empty;
    };
    Promise.all([
      fetchGrievanceSummary().catch(failed("GET /grievances/summary", [] as GrievanceSummaryCard[])),
      fetchGrievanceOptions().then((o) => o.categories.map((c) => ({ value: c.value, label: c.label })), failed("GET /grievances/options", [] as FilterOption[])),
      // The service has no list of locations: the menu offers the ones on the tickets, read page by page to the last.
      canFilterLocation
        ? listEveryGrievance().then((items) => [...new Set(items.map((g) => g.location ?? "").filter(Boolean))], failed("GET /grievances (locations)", [] as string[]))
        : Promise.resolve([] as string[]),
    ]).then(([cards, categories, locations]) => current && setLists({ reload, cards, categories, locations }));
    return () => {
      current = false;
    };
  }, [reload, canFilterLocation]);

  // A ticket's location may be a geo code ("kebele-ET…"): it is shown by its name, and filtered by the value the row carries.
  const locationText = useAreaText([...pageRows.map((g) => g.location), ...(lists?.locations ?? [])]);
  const rows = useMemo(() => pageRows.map((g) => (g.location ? { ...g, location: locationText(g.location) } : g)), [pageRows, locationText]);
  /** Opens a ticket by its number (the original of a duplicate): the row when it is on this page, else read from the API. */
  const ticketOf = (ticketId: string) => rows.find((g) => g.ticketId === ticketId) ?? grievanceStub(ticketId);
  // The duplicate an original was opened from in the detail view, so the user can go back to it.
  const [cameFrom, setCameFrom] = useState<Grievance | null>(null);
  const openTicket = (ticketId: string) => {
    setCameFrom(null);
    setSelected(ticketOf(ticketId));
  };

  const [isFiltersOpen, setIsFiltersOpen] = useState(false);
  const [selected, setSelected] = useState<Grievance | null>(null);
  /** Grievance whose "Upload evidence" modal is open. */
  const [uploading, setUploading] = useState<Grievance | null>(null);

  // One value per filter (the API takes one): picking another replaces the one before.
  const setFilter = (key: "category" | "status" | "location") => (next: Set<string>) => setFilters((prev) => ({ ...prev, [key]: latestOnly(next) }));

  const categoryOptions = lists?.categories ?? [];
  const statusOptions: FilterOption[] = (lists?.cards ?? []).filter((c) => c.status !== "All").map((c) => ({ value: c.status, label: c.label, count: c.count }));
  const locationOptions: FilterOption[] = (lists?.locations ?? []).map((value) => ({ value, label: locationText(value) })).sort((a, b) => a.label.localeCompare(b.label));
  const filterFields: FilterFieldConfig[] = [
    ...(categoryOptions.length > 0 ? [{ key: "category", label: "Category", allLabel: "All categories", placeholder: "All Categories", options: categoryOptions, hint: "One category at a time." }] : []),
    ...(statusOptions.length > 0 ? [{ key: "status", label: "Status", allLabel: "All statuses", placeholder: "All Statuses", options: statusOptions, hint: "One status at a time." }] : []),
    ...(canFilterLocation && locationOptions.length > 0 ? [{ key: "location", label: "Location", allLabel: "All locations", placeholder: "All Locations", options: locationOptions, hint: "One location at a time." }] : []),
  ];

  // Cards: the summary endpoint (whole-dataset counts) when it answered, else the list's total as "All".
  const cards: GrievanceStatCard[] =
    (lists?.cards ?? []).length > 0 ? (lists?.cards ?? []).map((c) => ({ status: c.status, label: c.label, count: c.count })) : [{ status: "All", label: "All", count: list.total }];
  const activeCard = [...filters.status][0] ?? "All";

  const filterCount = activeFilterCount(filters, range);
  const narrowed = filterCount > 0 || searchText.trim() !== "";
  // Farmer names for the farmers on this page (the list sends farmer_id only).
  const farmerNames = useFarmerNames(rows.map((g) => g.farmerId ?? ""));
  const onSort = (by: GrievanceSortBy) => setSort((current) => nextSort(current, by));
  const ariaSort = (by: GrievanceSortBy) => (sort.by !== by ? "none" : sort.order === "asc" ? "ascending" : "descending");

  return (
    <>
      <PageHeader
        title="Grievances"
        description="Raise and track grievances for yourself or on behalf of a farmer. Triage and resolution happen in the external Grievance Service - this surface is read-only for case handling."
        actions={
          readOnly ? undefined : (
            <RaiseGrievanceButton
              onSubmitted={refresh}
              className="w-full sm:w-auto inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-brand-green px-5 text-[14px] font-semibold text-white transition-colors hover:bg-brand-green-dark shadow-xs"
            />
          )
        }
      />
      {/* The list is read page by page, so there is no "showing the latest N of M": every ticket is reachable. */}
      <ServiceStatusBanner loading={loading} error={error} lastLoaded={loadedAt} total={list.total} shown={list.total} onRetry={refresh} />
      <GrievanceStats
        cards={cards}
        active={activeCard}
        onSelect={(status) => setFilter("status")(status === "All" ? new Set() : new Set([status]))}
      />

      <Card className="overflow-hidden p-0 shadow-card">
        {/* Toolbar */}
        <div className="flex flex-col gap-3 px-3.5 py-3 sm:px-5 sm:py-4 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-[15px] sm:text-[17px] font-semibold text-ink">All Grievances</h2>
              {activeCard !== "All" && (
                <span className="inline-flex items-center rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-brand-green border border-brand-green/20">
                  {activeCard}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[12px] sm:text-[13px] text-muted">Track and manage all reported grievances.</p>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 w-full md:w-auto">
            <SearchInput
              value={query}
              onChange={setQuery}
              placeholder={SEARCH_PLACEHOLDER}
              className="flex-1 min-w-0 md:w-[260px] lg:w-[280px]"
            />
            <AdvancedFiltersButton
              activeCount={filterCount}
              onClick={() => setIsFiltersOpen(true)}
              className="shrink-0 h-10 px-3 sm:px-4"
            />
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto green-scrollbar">
          {/* Fixed columns and one-line cells, so every row is the same height; Details shows the rest on hover. */}
          <table className="w-full min-w-[1330px] table-fixed border-collapse text-left">
            <colgroup>
              <col className="w-[56px]" />
              <col className="w-[190px]" />
              <col className="w-[190px]" />
              <col className="w-[130px]" />
              <col />
              <col className="w-[140px]" />
              <col className="w-[140px]" />
              {/* Submitted on: the date and time on one line, e.g. "Dec 1, 2026, 9:15 AM" */}
              <col className="w-[180px]" />
              <col className="w-[140px]" />
              <col className="w-[72px]" />
            </colgroup>
            <thead>
              <tr className="border-y border-line bg-surface text-[13.5px] sm:text-[14px] font-semibold text-slate-500">
                <th className="w-12 sm:w-14 px-3 sm:px-4 py-3 text-center font-semibold whitespace-nowrap">S.No.</th>
                <th className="whitespace-nowrap px-3.5 sm:px-4 py-3 font-semibold">Farmer</th>
                <th className="whitespace-nowrap px-3.5 sm:px-4 py-3 font-semibold">Submitted by</th>
                <th className="whitespace-nowrap px-3.5 sm:px-4 py-3 font-semibold" aria-sort={ariaSort("ticket_number")}>
                  <SortHeader label="Ticket ID" by="ticket_number" sort={sort} onSort={onSort} />
                </th>
                <th className="px-3.5 sm:px-4 py-3 font-semibold">Details</th>
                <th className="px-3.5 sm:px-4 py-3 font-semibold">
                  <FilterDropdown label="Category" allLabel="All categories" options={categoryOptions} selected={filters.category} onApply={setFilter("category")} />
                </th>
                <th className="px-3.5 sm:px-4 py-3 font-semibold">Location</th>
                <th className="whitespace-nowrap px-3.5 sm:px-4 py-3 font-semibold" aria-sort={ariaSort("creation")}>
                  <SortHeader label="Submitted on" by="creation" sort={sort} onSort={onSort} />
                </th>
                <th className="px-3.5 sm:px-4 py-3 text-center font-semibold">
                  <FilterDropdown label="Status" allLabel="All statuses" options={statusOptions} selected={filters.status} onApply={setFilter("status")} />
                </th>
                <th className="px-3.5 sm:px-4 py-3 text-center font-semibold whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="text-[13.5px] sm:text-[14px] text-slate-700">
              {loading && (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-[13.5px] text-muted">Loading grievances…</td>
                </tr>
              )}
              {!loading && rows.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-4 py-6">
                    {error ? (
                      <EmptyState title="Could not load grievances" hint={error} tone="error" actionLabel="Retry" onAction={refresh} />
                    ) : narrowed ? (
                      <EmptyState title="No grievances match the selected filters" hint="Clear a filter or try a different search." />
                    ) : (
                      <EmptyState title="No grievances yet" hint="Grievances you raise show up here." />
                    )}
                  </td>
                </tr>
              )}
              {rows.map((g, index) => {
                const sNo = (list.page - 1) * list.pageSize + index + 1;
                return (
                  <tr key={g.ticketId} className="h-[68px] border-b border-line-soft transition-colors last:border-0 hover:bg-surface">
                    <td className="whitespace-nowrap px-3 sm:px-4 py-3 text-center text-[13px] font-medium text-slate-500 align-middle">
                      {sNo}
                    </td>
                    <td className="px-3.5 sm:px-4 py-3 align-middle">
                      {/* The farmer it was raised for: the name from the Farmer Registry by farmer_id, the Farmer ID
                          under it; "—" for a grievance raised for the DA themselves. */}
                      {g.farmerId ? (
                        <PersonCell name={farmerNames[g.farmerId] || (g.farmerId in farmerNames ? g.farmerId : "Loading…")} subtitle={g.farmerId} truncate className="max-w-[220px]" />
                      ) : (
                        <span className="text-[13px] text-muted">—</span>
                      )}
                    </td>
                    <td className="px-3.5 sm:px-4 py-3 align-middle">
                      {/* Whoever raised it: the DA (on their own behalf or for a farmer) or the farmer. */}
                      <PersonCell name={g.submitter || "—"} truncate hideAvatar className="max-w-[240px]" />
                    </td>
                    <td className="truncate whitespace-nowrap px-3.5 sm:px-4 py-3 text-[13px] font-semibold text-ink align-middle" title={g.ticketId}>
                      {g.ticketId}
                    </td>
                    <td className="px-3.5 sm:px-4 py-3 align-middle">
                      <GrievanceDetailsCell grievance={g} />
                    </td>
                    <td className="truncate whitespace-nowrap px-3.5 sm:px-4 py-3 text-[13px] text-slate-700 align-middle" title={g.category || undefined}>
                      {g.category || "-"}
                    </td>
                    <td className="truncate whitespace-nowrap px-3.5 sm:px-4 py-3 text-[13px] text-slate-700 align-middle" title={g.location || undefined}>
                      {g.location || <span className="text-muted">-</span>}
                    </td>
                    <td className="whitespace-nowrap px-3.5 sm:px-4 py-3 text-[12.5px] sm:text-[13px] leading-snug text-slate-700 align-middle">
                      {g.submittedAt}
                    </td>
                    <td className="whitespace-nowrap px-3.5 sm:px-4 py-3 text-center align-middle">
                      <GrievanceStatusPill status={g.status} />
                      {g.duplicateOf && (
                        <button type="button" onClick={() => openTicket(g.duplicateOf!)} title={`Open ${g.duplicateOf}`} className="mt-1 block w-full text-[11.5px] text-muted hover:text-brand-green-dark cursor-pointer">
                          Duplicate of <span className="font-semibold underline underline-offset-2">{g.duplicateOf}</span>
                        </button>
                      )}
                    </td>
                    <td className="px-3.5 sm:px-4 py-3 text-center align-middle">
                      <GrievanceActionMenu ticketId={g.ticketId} onUploadEvidence={readOnly ? undefined : () => setUploading(g)} onView={() => setSelected(g)} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <TablePagination itemLabel="grievances" {...list.paginationProps} />
      </Card>

      <AdvancedFiltersDrawer
        isOpen={isFiltersOpen}
        onClose={() => setIsFiltersOpen(false)}
        fields={filterFields}
        filters={filters}
        // One value per field, as the API takes them: ticking another replaces the one before.
        normalize={singleValued}
        onApply={(next, dates) => {
          setFilters(singleValued(next));
          setRange(dates);
        }}
      />

      {selected && (
        <GrievanceDetailModal
          key={selected.ticketId}
          grievance={selected}
          onClose={() => { setSelected(null); setCameFrom(null); }}
          onOpenTicket={(ticketId) => { setCameFrom(selected); setSelected(ticketOf(ticketId)); }}
          backTo={cameFrom?.ticketId}
          onBack={() => { setSelected(cameFrom); setCameFrom(null); }}
        />
      )}
      {uploading && (
        <UploadEvidenceModal
          key={uploading.ticketId}
          ticketId={uploading.ticketId}
          onClose={() => setUploading(null)}
          onUpload={async (ticketId, file) => {
            await uploadEvidenceDocument(ticketId, file);
          }}
        />
      )}
    </>
  );
}
