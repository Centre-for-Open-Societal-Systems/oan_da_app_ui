"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { FormField } from "@/components/ui/FormField";
import { Select } from "@/components/ui/Select";
import { addFarmersToSegment, describeAddResult, listBeneficiarySegments, segmentTitle, type ApiSegment } from "@/features/beneficiaries";
import { AdvancedFiltersButton } from "@/components/ui/AdvancedFiltersButton";
import { SearchInput } from "@/components/ui/SearchInput";
import { EmptyState } from "@/components/ui/EmptyState";
import { useAuthStore } from "@/store/useAuthStore";
import { ExportButton } from "@/components/ui/ExportButton";
import { cn } from "@/lib/utils";
import { ALL_FARMERS_SEARCH, apiFarmerToFarmer, describeFarmerError, listFarmers, MAX_BATCH_FARMERS, MAX_GATHERING_FARMERS, PlanVisitModal } from "@/features/farmers";
import { FarmerAvatar } from "@/features/farmers";
import { farmerActivity, StatusPill } from "@/features/farmers";
import {
  applyFilters,
  countActiveFilters,
  EMPTY_FILTERS,
  type FarmerFilters,
  type FilterOption,
} from "@/features/farmers";
import type { FilterFieldConfig } from "@/components/ui/AdvancedFiltersDrawer";
import { Checkbox } from "@/components/ui/Checkbox";
import { FilterDropdown } from "@/components/ui/FilterDropdown";
import { AdvancedFiltersDrawer } from "@/components/ui/AdvancedFiltersDrawer";
import { FarmersPageHeader } from "./FarmersPageHeader";

import { PAGE_SIZES, TablePagination, TotalBadge } from "@/components/ui/TablePagination";
import { Spinner } from "@/components/ui/Spinner";
import { RowAction } from "@/components/ui/RowAction";
import { Banner } from "@/components/ui/Banner";
import { fileDate, type CsvColumn } from "@/lib/download";
import { downloadTable, formatLabel } from "@/lib/export";
import type { Farmer } from "@/features/farmers";
import { areaFilterBy, countAreaFilters, emptyAreaFilter, pruneAreaFilter, toAreaFilter, useAreaFilterFields, type AreaFilterSelection } from "@/features/geo";

const SEARCH_DEBOUNCE_MS = 400;

const STATUS_ORDER = ["Active", "Inactive"];

/** Filter options with counts from the loaded rows; `order` fixes the list, otherwise first-seen order. */
const optionsOf = (values: string[], order?: string[]): FilterOption[] =>
  (order ?? [...new Set(values)]).map((value) => ({ value, label: value, count: values.filter((v) => v === value).length }));

const SEARCH_PLACEHOLDER = "Search name, Farmer-ID or phone…";

// The visible table columns (Farmer Details split into name / email / phone).
const EXPORT_COLUMNS: CsvColumn<Farmer>[] = [
  { header: "Farmer ID", value: (f) => f.id },
  { header: "Name", value: (f) => f.name },
  { header: "Email", value: (f) => f.email },
  { header: "Phone", value: (f) => f.phone },
  { header: "Kebele", value: (f) => f.kebele },
  { header: "Woreda", value: (f) => f.woreda },
  { header: "Crop", value: (f) => f.crop },
  { header: "Land (ha)", value: (f) => (f.landUnknown ? "" : f.landHa) },
  { header: "Livestock", value: (f) => f.livestock },
  { header: "Livestock (heads)", value: (f) => f.livestockHeads },
  { header: "Approved Date", value: (f) => `${f.registeredAt} ${f.registeredTime}` },
  { header: "Status", value: (f) => farmerActivity(f.status) },
  { header: "Status reason", value: (f) => f.statusReason ?? "" },
];

export function FarmersTable() {
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [filters, setFilters] = useState<FarmerFilters>(EMPTY_FILTERS);
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);
  // Area filters run on the server (filter_by), so they cover every page. `draftArea` is what the open drawer holds.
  const [area, setArea] = useState<AreaFilterSelection>(emptyAreaFilter);
  const [draftArea, setDraftArea] = useState<AreaFilterSelection>(emptyAreaFilter);
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState<ReactNode>(null);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [noticeTone, setNoticeTone] = useState<"success" | "warning" | "error">("success");
  const [segments, setSegments] = useState<ApiSegment[] | null>(null);
  const [segmentsError, setSegmentsError] = useState<string | null>(null);
  const [segmentId, setSegmentId] = useState("");
  const [addingToSegment, setAddingToSegment] = useState(false);
  const role = useAuthStore((s) => s.role);
  const isDA = role === "DA";
  // POST /visits is open to DA, Supervisor and Admin; the Executive only reads.
  const canPlanVisit = role === "DA" || role === "Supervisor" || role === "Admin";
  const [isBatchOpen, setIsBatchOpen] = useState(false);
  // GET /farmers is scoped by the backend: a DA gets farmers in their kebele, a supervisor in their woreda, Admin all.
  // Search, paging and the area filters run on the server; the Status filter only narrows the page on screen.
  const [loaded, setLoaded] = useState<{ key: string; rows: Farmer[]; total: number; totalPages: number; error: string | null } | null>(null);
  const [searchText, setSearchText] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZES[0]);

  // One request per pause in typing, not per key press.
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearchText(query);
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query]);

  const areaKey = JSON.stringify(areaFilterBy(area));
  useEffect(() => {
    let current = true;
    const key = `${searchText}|${page}|${pageSize}|${areaKey}`;
    listFarmers({ searchText, page, pageSize, filterBy: JSON.parse(areaKey) as Record<string, unknown> })
      .then(({ items, total, totalPages }) => current && setLoaded({ key, rows: items.map(apiFarmerToFarmer), total, totalPages, error: null }))
      .catch((err: unknown) => current && setLoaded({ key, rows: [], total: 0, totalPages: 0, error: describeFarmerError(err) }));
    return () => {
      current = false;
    };
  }, [searchText, page, pageSize, areaKey]);

  // The first call after a while can take ~20 s, so the table shows a loading row until the page arrives.
  const loading = loaded === null || loaded.key !== `${searchText}|${page}|${pageSize}|${areaKey}`;
  const source = loading ? [] : loaded.rows;

  // The area filters of the user's role (none for a DA, Kebele for a Supervisor, … every level for an Admin), with
  // their options from the geo Master Data. Inside the open drawer a level follows what is being chosen above it.
  const areaFields = useAreaFilterFields(isFiltersOpen ? draftArea : area);
  const kebeleField = areaFields.find((f) => f.key === "kebele");
  const applyArea = (next: AreaFilterSelection) => {
    setArea(pruneAreaFilter(next));
    setPage(1);
    setSelected(new Set());
  };
  const statusOptions = optionsOf(source.map((f) => farmerActivity(f.status)), STATUS_ORDER);
  const filterFields: FilterFieldConfig[] = [
    ...areaFields,
    { key: "status", label: "Status", allLabel: "All Status", placeholder: "All Status", options: statusOptions },
  ];

  const selectedFarmers = source.filter((f) => selected.has(f.id));

  // The packages (GET /beneficiary-segments), read when "Add to Model Farmers" first opens.
  useEffect(() => {
    if (!isAddOpen || segments) return;
    let current = true;
    listBeneficiarySegments()
      .then((data) => {
        if (!current) return;
        setSegments(data);
        setSegmentId((prev) => prev || data[0]?.name || "");
      })
      .catch((err: unknown) => current && setSegmentsError(err instanceof Error ? err.message : "Could not load the packages."));
    return () => {
      current = false;
    };
  }, [isAddOpen, segments]);

  const addToBeneficiaries = async () => {
    if (!segmentId) return;
    setAddingToSegment(true);
    const result = await addFarmersToSegment(selectedFarmers, segmentId);
    setAddingToSegment(false);
    const { tone, text } = describeAddResult(result, segmentTitle(segments ?? [], segmentId));
    setNoticeTone(tone);
    setNotice(
      <>
        {text}{" "}
        <Link href="/model-farmers" className="font-semibold underline">View Model Farmers</Link>
      </>,
    );
    setSelected(new Set(result.failed.map((f) => f.farmer.id)));
    setIsAddOpen(false);
  };

  const rows = applyFilters(source, filters);
  const activeFilterCount = countActiveFilters(filters) + countAreaFilters(area);
  const paginationProps = {
    page,
    pageSize,
    total: loaded?.total ?? 0,
    totalPages: loaded?.totalPages || undefined,
    onPageChange: setPage,
    onPageSizeChange: (size: number) => {
      setPageSize(size);
      setPage(1);
    },
  };
  const allSelected = rows.length > 0 && rows.every((f) => selected.has(f.id));

  const setColumnFilter = (key: keyof FarmerFilters) => (next: Set<string>) =>
    setFilters((prev) => ({ ...prev, [key]: next }));

  const toggleAll = () =>
    setSelected(allSelected ? new Set() : new Set(rows.map((f) => f.id)));

  const toggleOne = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="flex w-full flex-col gap-3.5 sm:gap-4">
      <FarmersPageHeader
        actions={
          <ExportButton
            disabled={rows.length === 0}
            className="flex-1 sm:flex-initial w-full sm:w-[225px] sm:h-10 sm:px-4 sm:text-[14px] text-[13px]"
            onExport={(format) => {
              downloadTable(format, `farmers-report-${fileDate()}`, rows, EXPORT_COLUMNS, "Farmers report");
              setNoticeTone("success");
              setNotice(`Exported ${rows.length} farmer${rows.length === 1 ? "" : "s"} matching the current search and filters (${formatLabel(format)}).`);
            }}
          />
        }
      />

      <Card className="overflow-hidden p-0 shadow-card">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 xl:gap-3 p-3.5 sm:p-4 border-b border-line-soft xl:flex-nowrap xl:justify-between">
          {/* Left side: My Farmers, count, badge */}
          <div className="flex shrink-0 items-center gap-2 sm:gap-2.5 whitespace-nowrap">
            <h2 className="text-[15px] sm:text-[16px] font-semibold text-ink">My Farmers</h2>
            {/* Total farmers in the list; the selected count is on the Plan button. */}
            {loaded && !loaded.error && <TotalBadge total={loaded.total} itemLabel="farmers" />}
          </div>

          {/* Batch Actions Group */}
          {(canPlanVisit || selected.size > 0) && (
            <div className="flex items-center gap-2 w-full sm:w-auto sm:ml-auto shrink-0">
              {canPlanVisit && (
                <Button
                  variant="brandOutline"
                  size="md"
                  disabled={selectedFarmers.length === 0 || selected.size > MAX_GATHERING_FARMERS}
                  title={
                    selected.size > MAX_GATHERING_FARMERS
                      ? `You can select up to ${MAX_GATHERING_FARMERS} farmers for a gathering`
                      : selected.size === 0
                        ? `Select up to ${MAX_BATCH_FARMERS} farmers for a visit or ${MAX_GATHERING_FARMERS} for a gathering`
                        : undefined
                  }
                  onClick={() => setIsBatchOpen(true)}
                  className={cn(
                    "text-[12px] sm:text-[13px] h-9 sm:h-10 px-2.5 sm:px-3.5 whitespace-nowrap shrink-0",
                    selected.size > 0 ? "flex-1 sm:flex-initial" : "w-full sm:w-auto"
                  )}
                >
                  <span>
                    Plan <span className="hidden sm:inline">a </span>visit / gathering
                    {selected.size > 0 ? ` (${selected.size})` : ""}
                  </span>
                </Button>
              )}

              {selected.size > 0 && (
                <Button
                  variant="brand"
                  size="md"
                  onClick={() => {
                    setSegmentsError(null);
                    setIsAddOpen(true);
                  }}
                  className="flex-1 sm:flex-initial text-[12px] sm:text-[13px] h-9 sm:h-10 px-2.5 sm:px-3.5 whitespace-nowrap shrink-0"
                >
                  <span>
                    <span className="hidden sm:inline">Add to </span>Model Farmers ({selected.size})
                  </span>
                </Button>
              )}
            </div>
          )}

          {/* Search & Filters Group */}
          <div
            className={cn(
              "flex items-center gap-2 shrink-0 min-w-0 w-full xl:w-auto",
              !(canPlanVisit || selected.size > 0) && "sm:ml-auto"
            )}
          >
            <SearchInput
              value={query}
              onChange={setQuery}
              placeholder={SEARCH_PLACEHOLDER}
              className="flex-1 min-w-0 sm:w-auto xl:w-[240px] 2xl:w-[280px] xl:flex-initial [&_input]:w-full [&_input]:h-9 sm:[&_input]:h-10 text-[13px] sm:text-sm"
            />

            <AdvancedFiltersButton
              activeCount={activeFilterCount}
              onClick={() => {
                setDraftArea(area);
                setIsFiltersOpen(true);
              }}
              className="h-9 sm:h-10 px-2.5 sm:px-3.5 text-[12px] sm:text-[13px] shrink-0 whitespace-nowrap"
            />
          </div>
        </div>

        {loaded?.error && (
          <Banner tone="error" title="Farmers could not be loaded" className="mx-3.5 sm:mx-4 mb-3">
            {loaded.error}
          </Banner>
        )}
        {notice && <Banner tone={noticeTone} className="mx-3.5 sm:mx-4 mb-3" onDismiss={() => setNotice(null)}>{notice}</Banner>}
        {canPlanVisit && selected.size > MAX_GATHERING_FARMERS && (
          <Banner tone="warning" className="mx-3.5 sm:mx-4 mb-3">You can select up to {MAX_GATHERING_FARMERS} farmers for a gathering ({MAX_BATCH_FARMERS} for a visit). Unselect {selected.size - MAX_GATHERING_FARMERS} to plan it.</Banner>
        )}

        {/* Table (Desktop layout matching Visits tab with horizontal scroll, no fixed columns) */}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] lg:min-w-[980px] border-collapse text-left">
            <thead>
              <tr className="border-y border-line bg-surface text-[14px] font-semibold text-slate-500">
                <th className="w-14 px-4 py-3 align-middle">
                  <Checkbox checked={allSelected} onChange={toggleAll} aria-label="Select all farmers" />
                </th>
                <th className="px-4 py-3 font-semibold">Farmer Details</th>
                <th className="px-4 py-3 font-semibold">
                  {kebeleField ? (
                    <FilterDropdown label="Kebele" allLabel={kebeleField.allLabel} options={kebeleField.options} selected={area.kebele} onApply={(next) => applyArea({ ...area, kebele: next })} />
                  ) : (
                    "Kebele"
                  )}
                </th>
                <th className="px-4 py-3 font-semibold">Land</th>
                <th className="px-4 py-3 text-center font-semibold">Plots</th>
                <th className="px-4 py-3 text-center font-semibold">Approved Date</th>
                <th className="px-4 py-3 text-center font-semibold">
                  <FilterDropdown label="Status" allLabel="All Status" options={statusOptions} selected={filters.status} onApply={setColumnFilter("status")} />
                </th>
                <th className="px-4 py-3 text-center font-semibold">Action</th>
              </tr>
            </thead>
            <tbody className="text-[13.5px] sm:text-[14px] text-slate-700">
              {loading && (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-[13.5px] text-muted">
                    <Spinner className="mx-auto mb-2 h-5 w-5" />
                    Loading farmers… the first load can take up to 20 seconds.
                  </td>
                </tr>
              )}
              {!loading && rows.length === 0 && !loaded?.error && (
                <tr>
                  <td colSpan={8} className="px-4 py-6">
                    {source.length === 0 && countAreaFilters(area) === 0 ? (
                      <EmptyState title={searchText && searchText !== ALL_FARMERS_SEARCH ? "No farmers match your search" : isDA ? "No farmer assigned" : "No farmers in your area yet"} hint={searchText && searchText !== ALL_FARMERS_SEARCH ? "Try a name, a Farmer-ID or a phone number." : isDA ? "Farmers your supervisor assigns to you appear here." : "Approved farmers in your scope appear here."} />
                    ) : (
                      <EmptyState title="No farmers match the selected filters" hint="Clear a filter or try a different search." />
                    )}
                  </td>
                </tr>
              )}
              {rows.map((farmer) => {
                const isSelected = selected.has(farmer.id);
                return (
                  <tr
                    key={farmer.id}
                    className={cn(
                      "border-b border-line-soft transition-colors last:border-0 hover:bg-surface",
                      isSelected && "bg-brand-wash"
                    )}
                  >
                    <td className="w-14 px-4 py-3.5 align-middle">
                      <Checkbox
                        checked={isSelected}
                        onChange={() => toggleOne(farmer.id)}
                        aria-label={`Select ${farmer.name}`}
                      />
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <FarmerAvatar name={farmer.name} avatar={farmer.avatar} />
                        <div className="leading-tight">
                          <p className="font-semibold text-ink text-[13.5px] sm:text-[14px]">{farmer.name}</p>
                          <p className="mt-0.5 text-[12px] sm:text-[12.5px] text-muted">{[farmer.regId, farmer.phone || "—"].filter(Boolean).join(" · ")}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 leading-tight">
                      <span className="font-medium text-slate-800 text-[13px] sm:text-[13.5px] block">{farmer.kebele}</span>
                      <p className="mt-0.5 text-[11.5px] sm:text-[12px] text-muted">{[farmer.woreda, farmer.region].filter(Boolean).join(", ")}</p>
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap text-[13px]">{farmer.landUnknown ? "—" : `${farmer.landHa} ha`}</td>
                    <td className="px-4 py-3.5 text-center whitespace-nowrap text-[13px]">{farmer.plotsUnknown ? "—" : farmer.totalPlots}</td>
                    <td className="px-4 py-3.5 text-center leading-tight whitespace-nowrap text-[12px]">
                      {farmer.registeredAt}
                      <br />
                      {farmer.registeredTime && <span className="text-slate-500">- {farmer.registeredTime}</span>}
                    </td>
                    <td className="px-4 py-3.5 text-center whitespace-nowrap">
                      <StatusPill status={farmerActivity(farmer.status)} reason={farmer.statusReason} />
                    </td>
                    <td className="px-4 py-3.5 text-center">
                      <RowAction href={`/farmers/${farmer.internalId ?? farmer.regId ?? farmer.id}`} icon="view">View</RowAction>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <TablePagination {...paginationProps} itemLabel="farmers" showTotal={false} />

        <AdvancedFiltersDrawer
          isOpen={isFiltersOpen}
          onClose={() => setIsFiltersOpen(false)}
          fields={filterFields}
          filters={{ ...area, status: filters.status }}
          showDateRange={false}
          normalize={(next) => ({ ...next, ...pruneAreaFilter(toAreaFilter(next)) })}
          onDraftChange={(next) => setDraftArea(toAreaFilter(next))}
          onApply={(next) => {
            applyArea(toAreaFilter(next));
            setFilters({ ...EMPTY_FILTERS, status: next.status ?? new Set() });
          }}
        />

        {isBatchOpen && <PlanVisitModal farmers={selectedFarmers} allowGathering isOpen onClose={() => setIsBatchOpen(false)} />}

        <Modal
          isOpen={isAddOpen}
          onClose={() => !addingToSegment && setIsAddOpen(false)}
          title="Add to Model Farmers"
          subtitle={`${selectedFarmers.length} farmer${selectedFarmers.length === 1 ? "" : "s"} selected`}
          footer={
            <>
              <Button variant="outline" onClick={() => setIsAddOpen(false)} disabled={addingToSegment}>Cancel</Button>
              <Button variant="brand" onClick={() => void addToBeneficiaries()} disabled={!segmentId || addingToSegment}>{addingToSegment ? "Adding…" : "Add"}</Button>
            </>
          }
        >
          <div className="flex flex-col gap-4">
            {segmentsError && <Banner tone="error" title="Packages could not be loaded">{segmentsError}</Banner>}
            <FormField label="Package" htmlFor="bulk-segment" required hint="The farmer's kebele, woreda, zone and region are taken from their Farmer Registry record.">
              <Select id="bulk-segment" value={segmentId} onChange={(e) => setSegmentId(e.target.value)} disabled={!segments}>
                {!segments && <option value="">{segmentsError ? "No packages" : "Loading packages…"}</option>}
                {(segments ?? []).map((s) => <option key={s.name} value={s.name}>{s.title || s.name}</option>)}
              </Select>
            </FormField>
            <div>
              <p className="text-[14px] font-medium text-ink">Farmers</p>
              <ul className="mt-2 flex max-h-[220px] flex-col gap-2 overflow-y-auto">
                {selectedFarmers.map((f) => (
                  <li key={f.id} className="flex items-center gap-2.5 text-[14px]">
                    <FarmerAvatar name={f.name} avatar={f.avatar} />
                    <span className="text-ink">{f.name}</span>
                    <span className="text-[13px] text-muted">{f.kebele} · {f.crop} · {f.livestock}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </Modal>
      </Card>
    </div>
  );
}
