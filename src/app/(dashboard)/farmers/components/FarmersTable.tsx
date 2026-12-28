"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { FormField } from "@/components/ui/FormField";
import { Select } from "@/components/ui/Select";
import { addFarmersToSegment, describeAddResult, EligibilityChecklist, hasEligibility, listBeneficiarySegments, NO_CRITERIA_TEXT, type ApiSegment } from "@/features/beneficiaries";
import { AdvancedFiltersButton } from "@/components/ui/AdvancedFiltersButton";
import { SearchInput } from "@/components/ui/SearchInput";
import { EmptyState } from "@/components/ui/EmptyState";
import { useAuthStore } from "@/store/useAuthStore";
import { ExportButton } from "@/components/ui/ExportButton";
import { cn } from "@/lib/utils";
import { ALL_FARMER_STATUSES, ALL_FARMERS_SEARCH, apiFarmerToFarmer, describeFarmerError, listEveryFarmer, listFarmers, nameFarmerAreas, MAX_BATCH_FARMERS, MAX_GATHERING_FARMERS, PlanVisitModal } from "@/features/farmers";
import { FarmerAvatar } from "@/features/farmers";
import { PersonCell } from "@/components/ui/PersonCell";
import { farmerActivity, StatusPill } from "@/features/farmers";
import {
  applyFilters,
  countActiveFilters,
  EMPTY_FILTERS,
  FARMER_RECORD_STATUSES,
  STATUS_OPTIONS,
  type FarmerFilters,
  type FarmerRecordStatus,
} from "@/features/farmers";
import type { FilterFieldConfig } from "@/components/ui/AdvancedFiltersDrawer";
import { Checkbox } from "@/components/ui/Checkbox";
import { FilterDropdown } from "@/components/ui/FilterDropdown";
import { AdvancedFiltersDrawer } from "@/components/ui/AdvancedFiltersDrawer";
import { FarmersPageHeader } from "./FarmersPageHeader";

import { TablePagination, TotalBadge } from "@/components/ui/TablePagination";
import { useServerPagination } from "@/components/ui/useServerPagination";
import { Spinner } from "@/components/ui/Spinner";
import { RowAction } from "@/components/ui/RowAction";
import { Banner } from "@/components/ui/Banner";
import { fileDate, type CsvColumn } from "@/lib/download";
import { downloadTable, formatLabel, type ExportFormat } from "@/lib/export";
import type { Farmer } from "@/features/farmers";
import { useAreaFilter } from "@/features/geo";


// The registry's search looks at the name and the Farmer-ID.
const SEARCH_PLACEHOLDER = "Search name or Farmer-ID…";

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
  { header: "Status", value: (f) => farmerActivity(f.status, f.recordStatus) },
  { header: "Status reason", value: (f) => f.statusReason ?? "" },
];

export function FarmersTable() {
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [filters, setFilters] = useState<FarmerFilters>(EMPTY_FILTERS);
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);
  const [notice, setNotice] = useState<ReactNode>(null);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [noticeTone, setNoticeTone] = useState<"success" | "warning" | "error">("success");
  const [segments, setSegments] = useState<ApiSegment[] | null>(null);
  const [segmentsError, setSegmentsError] = useState<string | null>(null);
  const [segmentId, setSegmentId] = useState("");
  const [addingToSegment, setAddingToSegment] = useState(false);
  // The eligibility checklist of the selected farmers, over the package choice.
  const [checking, setChecking] = useState(false);
  const segment = segments?.find((s) => s.name === segmentId);
  const hasCriteria = hasEligibility(segment);
  const role = useAuthStore((s) => s.role);
  const isDA = role === "DA";
  // POST /visits is open to DA, Supervisor and Admin; the Executive only reads.
  const canPlanVisit = role === "DA" || role === "Supervisor" || role === "Admin";
  const [isBatchOpen, setIsBatchOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  // GET /farmers is scoped by the backend to the user's own area. Search, paging, the area filters and the Status filter
  // (filter_by.record_status) run on the server, so they cover every page.
  const area = useAreaFilter({ onChange: () => setSelected(new Set()) });
  const { filterBy } = area;
  // The page opens on every status ("All Status" sends ALL); picked statuses are filtered by the backend.
  const recordStatus: FarmerRecordStatus[] | typeof ALL_FARMER_STATUSES = filters.status.size ? FARMER_RECORD_STATUSES.filter((s) => filters.status.has(s)) : ALL_FARMER_STATUSES;
  const list = useServerPagination<Farmer>({
    filterKey: `${area.filterKey}|${String(recordStatus)}`,
    describeError: describeFarmerError,
    load: ({ searchText, page, pageSize }) =>
      listFarmers({ searchText, page, pageSize, filterBy, recordStatus }).then(async ({ items, total, totalPages }) => ({ rows: await nameFarmerAreas(items.map(apiFarmerToFarmer)), total, totalPages })),
  });
  // The first call after a while can take ~20 s, so the table shows a loading row until the page arrives.
  const { query, setQuery, searchText, loading, rows: source, paginationProps } = list;

  // The Kebele column filters too for a user with a Woreda of their own (a Supervisor): its Kebeles are listed at once.
  // For an Admin or an Executive the Kebeles follow a Woreda that is picked first, so they filter by Kebele in the
  // Advanced filters, where the Woreda is chosen beside it; the column is then a plain header. A user posted to one
  // Kebele has no Kebele filter at all.
  const kebeleField = area.levels.includes("woreda") ? undefined : area.field("kebele");
  const filterFields: FilterFieldConfig[] = [
    ...area.fields,
    { key: "status", label: "Status", allLabel: "All Status", placeholder: "All Status", options: STATUS_OPTIONS },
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

  const addToBeneficiaries = async (farmers: Farmer[]) => {
    if (!segment) return;
    setAddingToSegment(true);
    const result = await addFarmersToSegment(farmers, segment);
    setAddingToSegment(false);
    setChecking(false);
    // Read again on the next open: a package's criteria may have changed meanwhile.
    setSegments(null);
    const { tone, text } = describeAddResult(result, segment.title || segment.name);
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

  // Every farmer matching the search and filters (every page of GET /farmers), not only the page on screen.
  const exportAll = async (format: ExportFormat) => {
    setExporting(true);
    setNotice(null);
    try {
      const all = await nameFarmerAreas((await listEveryFarmer({ searchText, filterBy, recordStatus })).map(apiFarmerToFarmer));
      const exported = applyFilters(all, filters);
      downloadTable(format, `farmers-report-${fileDate()}`, exported, EXPORT_COLUMNS, "Farmers report");
      setNoticeTone("success");
      setNotice(`Exported all ${exported.length} farmer${exported.length === 1 ? "" : "s"} matching the current search and filters (${formatLabel(format)}).`);
    } catch (err) {
      setNoticeTone("error");
      setNotice(`The farmers could not be exported: ${describeFarmerError(err)}`);
    } finally {
      setExporting(false);
    }
  };
  const activeFilterCount = countActiveFilters(filters) + area.activeCount;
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
            label={exporting ? "Exporting…" : undefined}
            disabled={exporting || rows.length === 0}
            className="flex-1 sm:flex-initial w-full sm:w-[225px] sm:h-10 sm:px-4 sm:text-[14px] text-[13px]"
            onExport={(format) => void exportAll(format)}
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
            {list.ready && !list.error && <TotalBadge total={list.total} itemLabel="farmers" />}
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
                area.openDrawer();
                setIsFiltersOpen(true);
              }}
              className="h-9 sm:h-10 px-2.5 sm:px-3.5 text-[12px] sm:text-[13px] shrink-0 whitespace-nowrap"
            />
          </div>
        </div>

        {list.error && (
          <Banner tone="error" title="Farmers could not be loaded" className="mx-3.5 sm:mx-4 mb-3">
            {list.error}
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
                    <FilterDropdown label="Kebele" allLabel={kebeleField.allLabel} options={kebeleField.options} emptyText={kebeleField.emptyText} selected={area.applied.kebele} onApply={(next) => area.setLevel("kebele", next)} single />
                  ) : (
                    "Kebele"
                  )}
                </th>
                <th className="px-4 py-3 font-semibold">Land</th>
                <th className="px-4 py-3 text-center font-semibold">Plots</th>
                <th className="px-4 py-3 text-center font-semibold">Approved Date</th>
                <th className="px-4 py-3 text-center font-semibold">
                  <FilterDropdown label="Status" allLabel="All Status" options={STATUS_OPTIONS} selected={filters.status} onApply={setColumnFilter("status")} />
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
              {!loading && rows.length === 0 && !list.error && (
                <tr>
                  <td colSpan={8} className="px-4 py-6">
                    {source.length === 0 && area.activeCount === 0 ? (
                      <EmptyState title={searchText && searchText !== ALL_FARMERS_SEARCH ? "No farmers match your search" : isDA ? "No farmer assigned" : "No farmers in your area yet"} hint={searchText && searchText !== ALL_FARMERS_SEARCH ? "Try a name or a Farmer-ID." : isDA ? "Farmers your supervisor assigns to you appear here." : "Approved farmers in your scope appear here."} />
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
                      <PersonCell name={farmer.name} avatar={farmer.avatar} subtitle={[farmer.regId, farmer.phone || "—"].filter(Boolean).join(" · ")} />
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
                      <StatusPill status={farmerActivity(farmer.status, farmer.recordStatus)} reason={farmer.recordStatus ? undefined : farmer.statusReason} />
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

        <TablePagination {...paginationProps} itemLabel="farmers" />

        <AdvancedFiltersDrawer
          isOpen={isFiltersOpen}
          onClose={() => {
            area.closeDrawer();
            setIsFiltersOpen(false);
          }}
          fields={filterFields}
          filters={{ ...area.applied, status: filters.status }}
          showDateRange={false}
          {...area.drawer}
          onApply={(next) => {
            area.applyFrom(next);
            setFilters({ ...EMPTY_FILTERS, status: next.status ?? new Set() });
          }}
        />

        {isBatchOpen && <PlanVisitModal farmers={selectedFarmers} allowGathering isOpen onClose={() => setIsBatchOpen(false)} />}

        <Modal
          isOpen={isAddOpen}
          onClose={() => !checking && setIsAddOpen(false)}
          title="Add to Model Farmers"
          subtitle={`${selectedFarmers.length} farmer${selectedFarmers.length === 1 ? "" : "s"} selected`}
          footer={
            <>
              <Button variant="outline" onClick={() => setIsAddOpen(false)}>Cancel</Button>
              <Button variant="brand" onClick={() => setChecking(true)} disabled={!hasCriteria || selectedFarmers.length === 0}>Check eligibility</Button>
            </>
          }
        >
          <div className="flex flex-col gap-4">
            {segmentsError && <Banner tone="error" title="Packages could not be loaded">{segmentsError}</Banner>}
            <FormField label="Package" htmlFor="bulk-segment" required hint={segment && !hasCriteria ? NO_CRITERIA_TEXT : "The farmer's kebele, woreda, zone and region are taken from their Farmer Registry record."} hintTone={segment && !hasCriteria ? "error" : "muted"}>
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
        {checking && segment && (
          <EligibilityChecklist farmers={selectedFarmers} segment={segment} saving={addingToSegment} onClose={() => setChecking(false)} onDone={(farmers) => void addToBeneficiaries(farmers)} />
        )}
      </Card>
    </div>
  );
}
