"use client";

import { useState } from "react";
import { Card } from "@/components/ui/Card";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Pill } from "@/components/ui/Pill";
import { Button } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";
import { RowAction } from "@/components/ui/RowAction";
import { SearchInput } from "@/components/ui/SearchInput";
import { AdvancedFiltersButton } from "@/components/ui/AdvancedFiltersButton";
import { FilterDropdown, type FilterOption } from "@/components/ui/FilterDropdown";
import { AdvancedFiltersDrawer, type FilterFieldConfig, type FilterSelection } from "@/components/ui/AdvancedFiltersDrawer";
import { advisorUpdatedDate, defaultAdvisorArea, type Advisor } from "@/features/communication";
import { Banner } from "@/components/ui/Banner";
import { ExportButton } from "@/components/ui/ExportButton";
import { matchesQuery, searchPlaceholder } from "@/lib/search";
import { NO_DATE_RANGE, hasDateRange, inDateRange } from "@/lib/dateRange";
import { fileDate, type CsvColumn } from "@/lib/download";
import { downloadTable, formatLabel } from "@/lib/export";
import { areaFilterOptions } from "@/features/geo";
import { useAuthStore } from "@/store/useAuthStore";

const SEARCH_PLACEHOLDER = searchPlaceholder(["Name", "Expertise Area", "MoA Unit", "Region", "Woreda"]);

const EXPORT_COLUMNS: CsvColumn<Advisor>[] = [
  { header: "Advisor ID", value: (a) => a.id },
  { header: "Name", value: (a) => a.name },
  { header: "Expertise Area", value: (a) => a.expertise },
  { header: "MoA Unit / Directorate", value: (a) => a.unit },
  { header: "Region", value: (a) => a.region },
  { header: "Woreda", value: (a) => a.woreda },
  { header: "Phone", value: (a) => a.phone },
  { header: "Email", value: (a) => a.email },
  { header: "Availability", value: (a) => a.availability },
  { header: "Last Updated", value: (a) => a.updatedAt },
];

const optionsOf = (values: string[]): FilterOption[] =>
  [...new Set(values)].sort((a, b) => a.localeCompare(b)).map((value) => ({ value, label: value, count: values.filter((v) => v === value).length }));

interface AdvisorFilters extends FilterSelection {
  expertise: Set<string>;
  region: Set<string>;
  woreda: Set<string>;
}
const EMPTY: AdvisorFilters = { expertise: new Set(), region: new Set(), woreda: new Set() };

// MoA subject-matter experts the DA can reach out to. Read-only reference list; View opens the advisor page.
export function AdvisorDirectory({
  advisors,
  state = "ready",
  onRetry,
  onAddAdvisor,
}: {
  advisors: Advisor[];
  state?: "loading" | "ready" | "error";
  onRetry?: () => void;
  onAddAdvisor?: () => void;
}) {
  const [filters, setFilters] = useState<AdvisorFilters>(EMPTY);
  // The directory opens on the user's own Woreda (else Region) from GET /me. Set once, when the rows arrive; the user
  // can change or clear it like any other filter.
  const location = useAuthStore((s) => s.profile?.location);
  const [defaulted, setDefaulted] = useState(false);
  if (!defaulted && state === "ready" && advisors.length > 0) {
    setDefaulted(true);
    const own = defaultAdvisorArea(location, advisors);
    if (own) setFilters((prev) => ({ ...prev, [own.key]: new Set([own.value]) }));
  }
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);
  const [range, setRange] = useState(NO_DATE_RANGE);
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const expertiseOptions = optionsOf(advisors.map((a) => a.expertise));
  // Region and Woreda options: the areas of the user's own area from the geo Master Data, then those the rows hold.
  const regionOptions = areaFilterOptions(advisors.map((a) => a.region));
  const woredaOptions = areaFilterOptions(advisors.map((a) => a.woreda));
  const filterFields: FilterFieldConfig[] = [
    { key: "expertise", label: "Expertise Area", allLabel: "All expertise areas", placeholder: "All Expertise Areas", options: expertiseOptions },
    { key: "region", label: "Region", allLabel: "All regions", placeholder: "All Regions", options: regionOptions },
    { key: "woreda", label: "Woreda", allLabel: "All woredas", placeholder: "All Woredas", options: woredaOptions },
  ];

  const activeFilterCount = Object.values(filters).filter((set) => set.size > 0).length + (hasDateRange(range) ? 1 : 0);
  const setFilter = (key: keyof AdvisorFilters) => (next: Set<string>) => setFilters((prev) => ({ ...prev, [key]: next }));
  const has = (set: Set<string>, value: string) => set.size === 0 || set.has(value);

  const rows = advisors.filter(
    (a) =>
      has(filters.expertise, a.expertise) &&
      has(filters.region, a.region) &&
      has(filters.woreda, a.woreda) &&
      inDateRange(range, a.updatedAt) &&
      matchesQuery(query, a.name, a.id, a.expertise, a.unit, a.region, a.woreda, a.phone, a.email),
  );

  const columns: Column<Advisor>[] = [
    {
      key: "sno",
      header: "S.No.",
      align: "center",
      className: "w-16 min-w-[64px] whitespace-nowrap",
      cell: (a) => (
        <span className="text-[13px] font-medium text-muted">
          {rows.indexOf(a) + 1}
        </span>
      ),
    },
    {
      key: "advisor",
      header: "Advisor",
      cell: (a) => (
        <span className="flex flex-col">
          <span className="whitespace-nowrap font-semibold text-ink">{a.name}</span>
          <span className="text-[12.5px] text-muted">{a.id}</span>
        </span>
      ),
    },
    {
      key: "expertise",
      header: <FilterDropdown label="Expertise Area" allLabel="All expertise areas" options={expertiseOptions} selected={filters.expertise} onApply={setFilter("expertise")} />,
      cell: (a) => <Pill tone="blue" className="px-2.5 py-0.5 text-[12.5px]">{a.expertise}</Pill>,
    },
    { key: "unit", header: "MoA Unit / Directorate", cell: (a) => <span className="block min-w-[200px]">{a.unit}</span> },
    {
      key: "region",
      header: <FilterDropdown label="Region" allLabel="All regions" options={regionOptions} selected={filters.region} onApply={setFilter("region")} />,
      className: "whitespace-nowrap",
      cell: (a) => <span className="font-medium text-ink">{a.region}</span>,
    },
    {
      key: "woreda",
      header: <FilterDropdown label="Woreda" allLabel="All woredas" options={woredaOptions} selected={filters.woreda} onApply={setFilter("woreda")} />,
      className: "whitespace-nowrap",
      cell: (a) => <span className="text-ink-soft">{a.woreda}</span>,
    },
    {
      key: "contact",
      header: "Contact",
      cell: (a) => (
        <span className="flex flex-col whitespace-nowrap">
          <a href={`tel:${a.phone.replace(/\s/g, "")}`} className="text-ink hover:text-brand-green">{a.phone}</a>
          <a href={`mailto:${a.email}`} className="text-[12.5px] text-muted hover:text-brand-green">{a.email}</a>
        </span>
      ),
    },
    { key: "updated", header: "Last Updated", cell: (a) => <span className="whitespace-nowrap">{advisorUpdatedDate(a)}</span> },
    { key: "action", header: "Action", align: "center", cell: (a) => <RowAction icon="view" href={`/advisors/${a.id}`}>View</RowAction> },
  ];

  return (
    <div className="flex w-full flex-col gap-4">
      {/* Top Header Card with Export Report (Dropdown) on the Right */}
      <PageHeader
        title="Advisors"
        description="Directory of Ministry of Agriculture subject-matter experts DAs can reference for specialist advisory support. A reference list — not an HR record of MoA staff."
        actions={
          <div className="flex w-full sm:w-auto items-center justify-end gap-2.5">
            {onAddAdvisor && (
              <Button
                type="button"
                variant="brand"
                size="md"
                onClick={onAddAdvisor}
                className="h-10 gap-1.5 px-3.5 sm:px-4 text-[13.5px] font-semibold shadow-xs"
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" aria-hidden="true">
                  <path d="M12 5v14M5 12h14" />
                </svg>
                <span>Add advisor</span>
              </Button>
            )}
            <ExportButton
              disabled={rows.length === 0}
              className="h-10"
              onExport={(format) => {
                downloadTable(format, `advisors-report-${fileDate()}`, rows, EXPORT_COLUMNS, "Advisors report");
                setNotice(`Exported ${rows.length} advisor${rows.length === 1 ? "" : "s"} matching the current search and filters (${formatLabel(format)}).`);
              }}
            />
          </div>
        }
      />

      {notice && <Banner tone="success" onDismiss={() => setNotice(null)}>{notice}</Banner>}

      <Card className="overflow-hidden p-0 shadow-card">
        {/* Responsive Toolbar */}
        <div className="flex flex-col gap-3.5 px-4 py-3.5 sm:px-5 sm:py-4 md:flex-row md:items-center md:justify-between border-b border-line">
          <div className="flex items-center gap-2.5">
            <h2 className="text-[15px] sm:text-[16px] font-semibold text-ink">Advisor directory</h2>
            {state !== "loading" && (
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600 border border-slate-200/60">
                {rows.length === advisors.length ? `${advisors.length} advisors` : `${rows.length} of ${advisors.length} advisors`}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 sm:gap-3 w-full md:w-auto">
            <SearchInput
              value={query}
              onChange={setQuery}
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

        <DataTable
          itemLabel="advisors"
          columns={columns}
          rows={rows}
          rowKey={(a) => a.id}
          minWidth="1240px"
          state={state}
          onRetry={onRetry}
          emptyTitle={advisors.length === 0 ? "No advisors listed yet" : "No advisors match the selected filters"}
          emptyHint={advisors.length === 0 ? "MoA subject-matter experts appear here once an Administrator adds them." : "Clear a filter or try a different search."}
        />

        <AdvancedFiltersDrawer
          isOpen={isFiltersOpen}
          onClose={() => setIsFiltersOpen(false)}
          fields={filterFields}
          filters={filters}
          range={range}
          onApply={(next, dates) => {
            setRange(dates);
            setFilters({
              expertise: next.expertise ?? new Set(),
              region: next.region ?? new Set(),
              woreda: next.woreda ?? new Set(),
            });
          }}
        />
      </Card>
    </div>
  );
}
