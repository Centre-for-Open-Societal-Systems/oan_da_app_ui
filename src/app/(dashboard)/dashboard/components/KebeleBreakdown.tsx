"use client";

import { useMemo, useState } from "react";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorAlert } from "@/components/ui/ErrorAlert";
import { FilterDropdown, type FilterOption } from "@/components/ui/FilterDropdown";
import { SearchInput } from "@/components/ui/SearchInput";
import { AdvancedFiltersButton } from "@/components/ui/AdvancedFiltersButton";
import { AdvancedFiltersDrawer, type FilterFieldConfig } from "@/components/ui/AdvancedFiltersDrawer";
import { TablePagination, usePagination } from "@/components/ui/TablePagination";
import { matchesQuery, searchPlaceholder } from "@/lib/search";
import { cn } from "@/lib/utils";
import type { TeamKebeleRow } from "@/features/dashboard";
import { useOwnArea } from "@/features/geo";

const TH = "whitespace-nowrap px-4 py-3 font-semibold";

interface KebeleBreakdownProps {
  title: string;
  rows: TeamKebeleRow[];
  loading: boolean;
  error: string | null;
  /** Adds the Woreda column and filter, for a view over several Woredas (Executive). */
  showWoreda?: boolean;
}

const countOptions = (values: string[], label: (v: string) => string): FilterOption[] =>
  [...new Set(values)].map((v) => ({ value: v, label: label(v), count: values.filter((x) => x === v).length }));

/**
 * Kebele breakdown: each kebele with its linked farmers and agents (useTeamKebeles: My Teams + geo Master Data). The
 * rows are all on the screen, so search, filters and paging run here.
 */
export function KebeleBreakdown({ title, rows, loading, error, showWoreda = false }: KebeleBreakdownProps) {
  const [query, setQuery] = useState("");
  const [woredaFilter, setWoredaFilter] = useState<Set<string>>(new Set());
  const [kebeleFilter, setKebeleFilter] = useState<Set<string>>(new Set());
  const [agentsFilter, setAgentsFilter] = useState<Set<string>>(new Set());
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);
  // A Woreda or Kebele the user's own /me area fixes is no filter: the rows are limited to it (rows carry codes).
  const own = useOwnArea();
  const woredaIsFilter = showWoreda && own.isFilter("woreda");
  const kebeleIsFilter = own.isFilter("kebele");

  const woredaNames = Object.fromEntries(rows.map((r) => [r.woreda, r.woredaName]));
  const woredaOptions = countOptions(rows.map((r) => r.woreda), (w) => woredaNames[w] || w).sort((a, b) => a.label.localeCompare(b.label));
  // The Kebele and Agents lists follow the Woredas picked.
  const inWoredas = rows.filter((r) => woredaFilter.size === 0 || woredaFilter.has(r.woreda));
  const kebeleOptions: FilterOption[] = inWoredas.map((r) => ({ value: r.code, label: showWoreda ? `${r.name} (${r.woredaName})` : r.name, count: 1 }));
  const agentsOptions = countOptions(inWoredas.map((r) => String(r.agents)), (n) => `${n} ${n === "1" ? "agent" : "agents"}`).sort((a, b) => Number(a.value) - Number(b.value));

  const filterFields: FilterFieldConfig[] = [
    ...(woredaIsFilter ? [{ key: "woreda", label: "Woreda", allLabel: "All woredas", placeholder: "All Woredas", options: woredaOptions }] : []),
    ...(kebeleIsFilter ? [{ key: "kebele", label: "Kebele", allLabel: "All kebeles", placeholder: "All Kebeles", options: kebeleOptions }] : []),
    { key: "agents", label: "Agents", allLabel: "Any number of agents", placeholder: "Any Number Of Agents", options: agentsOptions },
  ];
  const activeFilterCount = [woredaFilter, kebeleFilter, agentsFilter].filter((set) => set.size > 0).length;

  const shown = useMemo(
    () =>
      rows.filter(
        (r) =>
          (woredaFilter.size === 0 || woredaFilter.has(r.woreda)) &&
          (kebeleFilter.size === 0 || kebeleFilter.has(r.code)) &&
          (agentsFilter.size === 0 || agentsFilter.has(String(r.agents))) &&
          matchesQuery(query, { kebele: `${r.name} ${r.code}`, woreda: showWoreda ? r.woredaName : "", farmers: r.farmers, agents: r.agents }),
      ),
    [rows, woredaFilter, kebeleFilter, agentsFilter, query, showWoreda],
  );

  const { pageRows, paginationProps } = usePagination(shown);
  const firstIndex = (paginationProps.page - 1) * paginationProps.pageSize;
  const columns = showWoreda ? 5 : 4;
  const hasFilter = activeFilterCount > 0 || query.trim() !== "";

  return (
    <Card className="overflow-hidden p-0 shadow-card">
      <div className="flex flex-col gap-3 px-4 py-4 md:flex-row md:items-center md:justify-between">
        <h2 className="text-[16px] font-semibold text-ink">{title}</h2>
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center lg:justify-end">
          <SearchInput value={query} onChange={setQuery} placeholder={searchPlaceholder(showWoreda ? ["Woreda", "Kebele", "Farmers", "Agents"] : ["Kebele", "Farmers", "Agents"])} />
          <AdvancedFiltersButton activeCount={activeFilterCount} onClick={() => setIsFiltersOpen(true)} />
        </div>
      </div>
      {error && (
        <div className="px-4 pb-3">
          <ErrorAlert message={`Could not load the kebeles from My Teams: ${error}`} />
        </div>
      )}
      <div className="overflow-x-auto" aria-busy={loading}>
        <table className={cn("w-full border-collapse text-left", showWoreda ? "min-w-[680px]" : "min-w-[560px]")}>
          <thead>
            <tr className="border-y border-line bg-surface text-[14px] font-semibold text-slate-500">
              <th className={cn(TH, "w-16 text-center")}>S.No.</th>
              {showWoreda && (
                <th className={TH}>
                  <FilterDropdown label="WOREDA" allLabel="All woredas" options={woredaOptions} selected={woredaFilter} onApply={setWoredaFilter} />
                </th>
              )}
              <th className={TH}>
                <FilterDropdown label="KEBELE" allLabel="All kebeles" options={kebeleOptions} selected={kebeleFilter} onApply={setKebeleFilter} />
              </th>
              <th className={cn(TH, "text-center")}>Linked farmers</th>
              <th className={cn(TH, "text-center")}>Agents</th>
            </tr>
          </thead>
          <tbody className="text-[14px] text-slate-700">
            {loading && (
              <tr>
                <td colSpan={columns} className="px-4 py-8 text-center text-[13.5px] text-muted">Loading kebeles…</td>
              </tr>
            )}
            {!loading && !error && rows.length === 0 && (
              <tr>
                <td colSpan={columns} className="px-4 py-6">
                  <EmptyState title="No kebeles in your scope yet" hint="Kebeles appear here once DAs are posted to them in the DA Hierarchy." />
                </td>
              </tr>
            )}
            {!loading && rows.length > 0 && shown.length === 0 && hasFilter && (
              <tr>
                <td colSpan={columns} className="px-4 py-6">
                  <EmptyState title="No kebeles match the selected filters" hint="Clear a filter or try a different search." />
                </td>
              </tr>
            )}
            {pageRows.map((r, i) => (
              <tr key={r.code} className="border-b border-line-soft transition-colors last:border-0 hover:bg-surface">
                <td className="px-4 py-3 text-center">{firstIndex + i + 1}</td>
                {showWoreda && <td className="px-4 py-3">{r.woredaName || "—"}</td>}
                <td className="px-4 py-3 text-ink">{r.name}</td>
                <td className="px-4 py-3 text-center">{r.farmers.toLocaleString()}</td>
                <td className="px-4 py-3 text-center">{r.agents}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {shown.length > 0 && <TablePagination {...paginationProps} itemLabel="Kebeles" />}

      <AdvancedFiltersDrawer
        showDateRange={false}
        isOpen={isFiltersOpen}
        onClose={() => setIsFiltersOpen(false)}
        fields={filterFields}
        filters={{ woreda: woredaFilter, kebele: kebeleFilter, agents: agentsFilter }}
        onApply={(next) => {
          setWoredaFilter(next.woreda ?? new Set());
          setKebeleFilter(next.kebele ?? new Set());
          setAgentsFilter(next.agents ?? new Set());
        }}
      />
    </Card>
  );
}
