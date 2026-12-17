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
import { useFarmerIdsMatching, useFarmerNames } from "@/features/farmers";
import { AdvancedFiltersDrawer, type FilterFieldConfig, type FilterSelection } from "@/components/ui/AdvancedFiltersDrawer";
import { FilterDropdown, type FilterOption } from "@/components/ui/FilterDropdown";
import { TablePagination } from "@/components/ui/TablePagination";
import { fetchGrievanceSummary, GRIEVANCE_PAGE_MAX, listGrievances, toGrievance, type GrievanceSummaryCard } from "@/features/grievances";
import { logFailedRequest } from "@/lib/devLog";
import { GrievanceStatusPill } from "@/features/grievances";
import { GrievanceDetailModal, UploadEvidenceModal, uploadEvidenceDocument } from "@/features/grievances";
import type { Grievance } from "@/features/grievances";
import { GrievanceStats, type GrievanceStatCard } from "./GrievanceStats";
import { RaiseGrievanceButton } from "./RaiseGrievanceButton";
import { ServiceStatusBanner } from "./ServiceStatusBanner";
import { matchesQuery, searchPlaceholder } from "@/lib/search";
import { useAuthStore } from "@/store/useAuthStore";

const SEARCH_PLACEHOLDER = searchPlaceholder(["Ticket ID", "Farmer", "Details", "Category", "Status", "Location"]);

interface Filters extends FilterSelection {
  category: Set<string>;
  status: Set<string>;
  location: Set<string>;
}

const EMPTY: Filters = { category: new Set(), status: new Set(), location: new Set() };

/** Count by key over a list → filter-dropdown options (value = label). */
function toOptions(values: string[]): FilterOption[] {
  const counts = new Map<string, number>();
  for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([value, count]) => ({ value, label: value, count }));
}

type Loaded = { reload: number; rows: Grievance[]; total: number; cards: GrievanceSummaryCard[]; error: string | null; at: Date };

export function GrievancesTable() {
  // The Location is a Kebele name: where /me fixes the Kebele (a DA), every grievance is in it, so it is no filter.
  const own = useOwnArea();
  /** The Executive only reads grievances: no Raise Grievance and no Upload Evidence. */
  const readOnly = useAuthStore((st) => st.role) === "Executive";
  // GET /grievances is scoped by DA Services: a DA gets their own tickets, a Supervisor their Woreda's.
  const [reload, setReload] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    let current = true;
    // One page at the API's maximum, newest first as the API sorts it, so the newest tickets are always on it; the
    // table searches, filters and pages that page here. Stat cards come from the summary endpoint (whole-dataset
    // counts), falling back to the fetched page's counts if that call fails.
    const summary = fetchGrievanceSummary().catch((err: unknown) => {
      logFailedRequest("GET /grievances/summary", err);
      return [] as GrievanceSummaryCard[];
    });
    Promise.all([listGrievances({ page: 1, pageSize: GRIEVANCE_PAGE_MAX }), summary])
      .then(([list, cards]) => current && setLoaded({ reload, rows: list.items.map(toGrievance), total: list.total, cards, error: null, at: new Date() }))
      .catch((err: unknown) => current && setLoaded((prev) => ({ reload, rows: prev?.rows ?? [], total: prev?.total ?? 0, cards: prev?.cards ?? [], error: err instanceof Error ? err.message : "Could not load grievances.", at: new Date() })));
    return () => {
      current = false;
    };
  }, [reload]);

  const loading = loaded?.reload !== reload;
  // A ticket's location may be a geo code ("kebele-ET…"): it is shown, filtered and searched by its name.
  const loadedRows = loaded?.rows;
  const locationText = useAreaText((loadedRows ?? []).map((g) => g.location));
  const all = useMemo(() => (loadedRows ?? []).map((g) => (g.location ? { ...g, location: locationText(g.location) } : g)), [loadedRows, locationText]);
  const refresh = () => setReload((r) => r + 1);

  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [query, setQuery] = useState("");
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);
  const [selected, setSelected] = useState<Grievance | null>(null);
  /** Grievance whose "Upload evidence" modal is open. */
  const [uploading, setUploading] = useState<Grievance | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const activeFilterCount = Object.values(filters).filter((set) => set.size > 0).length;

  const setFilter = (key: keyof Filters) => (next: Set<string>) => {
    setFilters((prev) => ({ ...prev, [key]: next }));
    setPage(1);
  };

  // Filter options: statuses from the summary cards (the service's own vocabulary); category / location from rows.
  const categoryOptions = toOptions(all.map((g) => g.category));
  const locationOptions = toOptions(all.map((g) => g.location ?? "").filter(Boolean));
  const statusOptions: FilterOption[] = (loaded?.cards ?? [])
    .filter((c) => c.status !== "All")
    .map((c) => ({ value: c.status, label: c.label, count: c.count }));
  const filterFields: FilterFieldConfig[] = [
    { key: "category", label: "Category", allLabel: "All categories", placeholder: "All Categories", options: categoryOptions },
    ...(statusOptions.length > 0 ? [{ key: "status", label: "Status", allLabel: "All statuses", placeholder: "All Statuses", options: statusOptions }] : []),
    ...(own.isFilter("kebele") && locationOptions.length > 0 ? [{ key: "location", label: "Location", allLabel: "All locations", placeholder: "All Locations", options: locationOptions }] : []),
  ];

  // The search also finds a grievance by its farmer's name: the list holds farmer_id only, so the Farmer Registry is
  // searched for the text and a grievance whose farmer_id is among the matches counts.
  const farmerMatches = useFarmerIdsMatching(query);
  const matchesFarmer = (g: Grievance) => !!g.farmerId && !!farmerMatches?.has(g.farmerId.trim().toLowerCase());

  // Every filter except status: so each stat card's number matches the table once that status is picked.
  const scoped = all.filter(
    (g) =>
      (filters.category.size === 0 || filters.category.has(g.category)) &&
      (filters.location.size === 0 || filters.location.has(g.location ?? "")) &&
      (matchesQuery(query, g) || matchesFarmer(g)),
  );
  const rows = scoped.filter((g) => filters.status.size === 0 || filters.status.has(g.status));

  // Cards: the summary endpoint when it answered, else counts of the fetched rows with a leading "All".
  const cards: GrievanceStatCard[] =
    (loaded?.cards ?? []).length > 0
      ? (loaded?.cards ?? []).map((c) => ({ status: c.status, label: c.label, count: c.count }))
      : [{ status: "All", label: "All", count: all.length }, ...toOptions(all.map((g) => g.status)).map((o) => ({ status: o.value, label: o.label, count: o.count ?? 0 }))];
  const activeCard = filters.status.size === 1 ? [...filters.status][0] : "All";

  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageRows = rows.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  // Farmer names for the farmers on this page (the list sends farmer_id only).
  const farmerNames = useFarmerNames(pageRows.map((g) => g.farmerId ?? ""));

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
      <ServiceStatusBanner loading={loading} error={loaded?.error ?? null} lastLoaded={loaded?.at ?? null} total={loaded?.total ?? 0} shown={all.length} onRetry={refresh} />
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
              onChange={(value) => { setQuery(value); setPage(1); }}
              placeholder={SEARCH_PLACEHOLDER}
              className="flex-1 min-w-0 md:w-[260px] lg:w-[280px]"
            />
            <AdvancedFiltersButton
              activeCount={activeFilterCount}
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
              <col className="w-[120px]" />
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
                <th className="whitespace-nowrap px-3.5 sm:px-4 py-3 font-semibold">Ticket ID</th>
                <th className="px-3.5 sm:px-4 py-3 font-semibold">Details</th>
                <th className="px-3.5 sm:px-4 py-3 font-semibold">
                  <FilterDropdown label="Category" allLabel="All categories" options={categoryOptions} selected={filters.category} onApply={setFilter("category")} />
                </th>
                <th className="px-3.5 sm:px-4 py-3 font-semibold">Location</th>
                <th className="whitespace-nowrap px-3.5 sm:px-4 py-3 font-semibold">Submitted on</th>
                <th className="px-3.5 sm:px-4 py-3 text-center font-semibold">
                  <FilterDropdown label="Status" allLabel="All statuses" options={statusOptions} selected={filters.status} onApply={setFilter("status")} />
                </th>
                <th className="px-3.5 sm:px-4 py-3 text-center font-semibold whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="text-[13.5px] sm:text-[14px] text-slate-700">
              {loading && all.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-[13.5px] text-muted">Loading grievances…</td>
                </tr>
              )}
              {!loading && pageRows.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-4 py-6">
                    {all.length === 0 ? (
                      <EmptyState title={loaded?.error ? "Could not load grievances" : "No grievances yet"} hint={loaded?.error ?? "Grievances you raise show up here."} tone={loaded?.error ? "error" : "muted"} />
                    ) : (
                      <EmptyState title="No grievances match the selected filters" hint="Clear a filter or try a different search." />
                    )}
                  </td>
                </tr>
              )}
              {pageRows.map((g, index) => {
                const sNo = (currentPage - 1) * pageSize + index + 1;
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

        <TablePagination
          itemLabel="grievances"
          page={currentPage}
          pageSize={pageSize}
          total={rows.length}
          onPageChange={setPage}
          onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
        />
      </Card>

      <AdvancedFiltersDrawer
        isOpen={isFiltersOpen}
        onClose={() => setIsFiltersOpen(false)}
        fields={filterFields}
        filters={filters}
        onApply={(next) => {
          setFilters({
            category: next.category ?? new Set(),
            status: next.status ?? new Set(),
            location: next.location ?? new Set(),
          });
          setPage(1);
        }}
      />

      {selected && <GrievanceDetailModal key={selected.ticketId} grievance={selected} onClose={() => setSelected(null)} />}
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
