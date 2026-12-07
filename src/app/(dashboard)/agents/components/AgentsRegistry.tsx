"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui/Card";
import { AdvancedFiltersButton } from "@/components/ui/AdvancedFiltersButton";
import { MENU_ICONS, RowMenu } from "@/components/ui/RowMenu";
import { PersonCell } from "@/components/ui/PersonCell";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Pill } from "@/components/ui/Pill";
import { SearchInput } from "@/components/ui/SearchInput";
import { Banner } from "@/components/ui/Banner";
import { ExportButton } from "@/components/ui/ExportButton";
import { FilterDropdown, type FilterOption } from "@/components/ui/FilterDropdown";
import { AdvancedFiltersDrawer, type FilterFieldConfig, type FilterSelection } from "@/components/ui/AdvancedFiltersDrawer";
import { PAGE_SIZES, TablePagination } from "@/components/ui/TablePagination";
import { useAuthStore } from "@/store/useAuthStore";
import { AgentsPageHeader, apiAgentToAgent, describeAgentError, fetchTodayAttendance, hierarchyNodeName, importStatusLabel, lacksRegistryFields, listMyTeam, withRegistryFields, listWholeTeam, mapWithLimit, ownRowsFirst, useAgentCodeNames, useReportsTo, type Agent, type TodayAttendance, type AgentFacets, type AgentFilterField, type AgentFilters, type AgentImport, type HierarchyNode, type TeamKind } from "@/features/agents";
import { useMyProfile } from "@/features/profile";
import { searchPlaceholder } from "@/lib/search";
import { logFailedRequest } from "@/lib/devLog";
import { fileDate, type CsvColumn } from "@/lib/download";
import { downloadTable, formatLabel, type ExportFormat } from "@/lib/export";
import { ImportAgentsModal } from "./ImportAgentsModal";

const SEARCH_DEBOUNCE_MS = 400;
const UNASSIGNED = "—";

/** An exported row: the agent, whether it is the signed-in user, and today's attendance when the export includes it. */
type ExportRow = Omit<Agent, "today"> & { isMe: boolean; today?: TodayAttendance | null };

// The registry columns in table order — used by Export.
const CSV_COLUMNS: CsvColumn<ExportRow>[] = [
  { header: "DA-ID", value: (a) => a.daId },
  { header: "Full Name", value: (a) => a.fullName },
  { header: "Fayda ID", value: (a) => a.faydaId },
  { header: "Specialisation", value: (a) => a.specialisation },
  { header: "Assigned Kebele", value: (a) => (a.kebele === UNASSIGNED ? "Unassigned" : a.kebele) },
  { header: "Woreda", value: (a) => a.woreda },
  { header: "Farmer Count", value: (a) => a.farmerCount },
  { header: "You", value: (a) => (a.isMe ? "Yes" : "") },
];

/** Check in / Check out of today, added to the export for the Supervisor and the Admin. */
const ATTENDANCE_CSV_COLUMNS: CsvColumn<ExportRow>[] = [
  { header: "Check in (today)", value: (a) => a.today?.checkIn ?? "" },
  { header: "Check out (today)", value: (a) => a.today?.checkOut ?? "" },
  { header: "Hours logged", value: (a) => a.today?.hours ?? "" },
];

/** Today's attendance calls the export runs at once (one per DA; there is no team-wide attendance API). */
const EXPORT_ATTENDANCE_CONCURRENCY = 6;

/** Today's attendance per DA-ID: undefined while loading, null when it could not be read (or the DA has no portal user). */
type AttendanceMap = Record<string, TodayAttendance | null | undefined>;

const importNotice = (imported: AgentImport) =>
  `${imported.file_name ?? "The file"} was handed to the DA Registry (${imported.rows ?? "?"} agents, ${importStatusLabel(imported.status).toLowerCase()}${imported.registry_import_id ? `, registry import ${imported.registry_import_id}` : ""}). Rows it accepts wait for its two-stage approval; rows it refuses appear under Import exceptions.`;

// The backend searches DA-ID and name and applies every filter, so filters reach every page, not just this one.
const SEARCH_PLACEHOLDER = searchPlaceholder(["DA-ID", "Full Name"]);

interface Filters extends FilterSelection {
  region: Set<string>;
  woreda: Set<string>;
  kebele: Set<string>;
  specialisation: Set<string>;
}
const EMPTY: Filters = { region: new Set(), woreda: new Set(), kebele: new Set(), specialisation: new Set() };
// The API field each filter sends.
const FIELD: Record<keyof Filters, AgentFilterField> = {
  region: "region",
  woreda: "woreda",
  kebele: "kebele",
  specialisation: "specialisation",
};
// Picking a Region resets the Woredas and Kebeles under it; picking a Woreda resets the Kebeles.
const DEPENDENTS: Partial<Record<keyof Filters, (keyof Filters)[]>> = { region: ["woreda", "kebele"], woreda: ["kebele"] };

const toApiFilters = (filters: Filters): AgentFilters =>
  Object.fromEntries((Object.keys(FIELD) as (keyof Filters)[]).map((key) => [FIELD[key], [...filters[key]].sort()]));

/** A filter's options from the facets; a chosen value the facets no longer list stays, with a count of 0. */
const optionsFor = (facets: AgentFacets, key: keyof Filters, selected: Set<string>): FilterOption[] => {
  const options: FilterOption[] = (facets[FIELD[key]] ?? []).map(({ value, label, count }) => ({ value, label, count }));
  for (const value of selected) if (!options.some((o) => o.value === value)) options.push({ value, label: value, count: 0 });
  return options;
};

// FR-02 §3.2.1–3.2.2: the registry columns (without Active Status, Approval Status, Last Updated and the access
// toggle, left out on request), combinable/resettable filters, search by DA-ID or name. Rows come from
// the DA Registry through GET /da-services/agents/my-team (Admin: every DA; Supervisor: the DAs posted to their
// Woreda; another manager: everyone who reports to them in the DA Hierarchy; a DA: the DAs posted to their Kebele). Search, filters and paging run on the server; the
// filter menus list the backend's facets, counted over the whole team. A DA (My Teams) gets the same grid, read-only:
// no row links (the /agents pages are closed to DAs), no import, and their own row marked "You".
export function AgentsRegistry() {
  const router = useRouter();
  const role = useAuthStore((s) => s.role);
  // Bulk import needs the registry's Intake Officer role, which only the OAN Administrator holds.
  const canImport = role === "Admin";
  const isDA = role === "DA";
  // The Supervisor's My Teams and the Admin's Agents list show each DA's check-in and check-out time today.
  const showAttendance = role === "Supervisor" || role === "Admin";
  const profileDaId = useAuthStore((s) => s.profile?.daId ?? null);
  const myEmail = useAuthStore((s) => s.user?.email || s.user?.id || "").toLowerCase();
  // /me sends no DA-ID, so the signed-in user's own DA-ID comes from GET /profile/my_profile (shared, cached), which
  // also names (by DA-ID) whom they report to: the last fallback for "Reports to", for every role.
  const myProfile = useMyProfile()?.profile;
  const profileBossId = typeof myProfile?.reports_to === "string" ? myProfile.reports_to.trim() || null : null;
  const myDaId = profileDaId ?? (myProfile?.da_id || null);
  /** The signed-in user's own row: by DA-ID, or by the portal user (email) bound to the DA record. */
  const isMe = useCallback(
    (a: Agent) => (!!myDaId && a.daId === myDaId) || (!!myEmail && a.user?.toLowerCase() === myEmail),
    [myDaId, myEmail],
  );
  const [query, setQuery] = useState("");
  const [searchText, setSearchText] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZES[PAGE_SIZES.length - 1]);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; rows: Agent[]; total: number; error: string | null } | null>(null);
  // The last facets the backend sent; kept while the next page loads so the filter menus do not empty.
  const [facets, setFacets] = useState<AgentFacets>({});
  // How the backend chose the team ("all" for an Admin); "all" until the first answer.
  const [team, setTeam] = useState<TeamKind>("all");
  // Whom the signed-in user reports to in the DA Hierarchy, shown beside Export.
  const [boss, setBoss] = useState<HierarchyNode | null>(null);
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  // One request per pause in typing, not per key press.
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearchText(query.trim());
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query]);

  const apiFilters = useMemo(() => toApiFilters(filters), [filters]);
  const filterKey = JSON.stringify(apiFilters);
  const requestKey = `${searchText}|${page}|${pageSize}|${attempt}|${filterKey}`;
  useEffect(() => {
    let current = true;
    // One call for every officer (GET /agents/my-team): the backend takes the team from the DA Hierarchy (Admin every
    // DA, a manager their reports), applies the filters and sends the facets for the filter menus.
    listMyTeam({ search: searchText || undefined, filters: JSON.parse(filterKey) as AgentFilters, limit: pageSize, start: (page - 1) * pageSize })
      .then(({ agents, total, facets: next, team: nextTeam, reportsTo }) => {
        if (!current) return;
        setLoaded({ key: requestKey, rows: agents.map(apiAgentToAgent), total, error: null });
        setFacets(next);
        setTeam(nextTeam);
        setBoss(reportsTo);
        // Rows whose DA Hierarchy node has no Fayda ID / Specialisation / phone get them from the registry record.
        if (agents.some(lacksRegistryFields)) {
          void withRegistryFields(agents).then(
            (filled) => current && setLoaded((prev) => (prev?.key === requestKey ? { ...prev, rows: filled.map(apiAgentToAgent) } : prev)),
          );
        }
      })
      .catch((err: unknown) => current && setLoaded({ key: requestKey, rows: [], total: 0, error: describeAgentError(err) }));
    return () => {
      current = false;
    };
  }, [searchText, page, pageSize, attempt, requestKey, filterKey]);

  // "Reports to": the team list's reports_to, else the fallbacks of useReportsTo, once the team list has answered.
  const reportsToName = useReportsTo({ ready: loaded !== null && !loaded.error, teamBossName: hierarchyNodeName(boss), isDA, profileBossId });

  // The registry reads every DA's record, so a page can take a few seconds on the first load.
  const loading = loaded === null || loaded.key !== requestKey;
  // A specialisation comes as its DA_SPECIALISATION code; the grid, the filter and the export show its name.
  const { nameAgent, specialisationName } = useAgentCodeNames();
  const source = useMemo(() => (loading || !loaded ? [] : loaded.rows.map(nameAgent)), [loading, loaded, nameAgent]);

  const activeFilterCount = Object.values(filters).filter((set) => set.size > 0).length;

  // Any filter change starts again from page 1; a Region or Woreda change resets the areas under it.
  const applyFilters = (next: Filters, changed: (keyof Filters)[]) => {
    const reset = changed.flatMap((key) => DEPENDENTS[key] ?? []).filter((key) => !changed.includes(key));
    setFilters({ ...next, ...Object.fromEntries(reset.map((key) => [key, new Set<string>()])) });
    setPage(1);
  };
  const setFilter = (key: keyof Filters) => (next: Set<string>) => applyFilters({ ...filters, [key]: next }, [key]);

  const options = (key: keyof Filters) => optionsFor(facets, key, filters[key]);
  const specialisationOptions = options("specialisation").map((o) => ({ ...o, label: specialisationName(o.value) || o.label }));
  const kebeleOptions = options("kebele");
  const woredaOptions = options("woreda");
  const filterFields: FilterFieldConfig[] = [
    // Region and Woreda filters show for every DA (Admin) or when the team spans more than one.
    ...(team === "all" || options("region").length > 1 ? [{ key: "region", label: "Region", allLabel: "All regions", placeholder: "All Regions", options: options("region") }] : []),
    ...(team === "all" || woredaOptions.length > 1 ? [{ key: "woreda", label: "Woreda", allLabel: "All woredas", placeholder: "All Woredas", options: woredaOptions }] : []),
    { key: "kebele", label: "Kebele", allLabel: "All kebeles", placeholder: "All Kebeles", options: kebeleOptions },
    { key: "specialisation", label: "Specialisation", allLabel: "All specialisations", placeholder: "All", options: specialisationOptions },
  ];

  // The backend has already applied the filters; the signed-in user's own row goes to the top.
  const rows = useMemo(() => ownRowsFirst(source, isMe), [source, isMe]);

  // Today's punches: GET /agents/my-team rows carry check_in / check_out, so nothing else is read. Only a row without
  // them (an older backend) is read per DA (GET /attendance-punches?user=).
  const [attendance, setAttendance] = useState<AttendanceMap>({});
  useEffect(() => {
    if (!showAttendance || rows.length === 0) return;
    let current = true;
    // A DA without a portal user has no punches to read; the cells show "—" for them.
    for (const a of rows) {
      if (!a.user || a.today) continue;
      fetchTodayAttendance(a.user).then(
        (today) => current && setAttendance((prev) => ({ ...prev, [a.daId]: today })),
        (err: unknown) => {
          logFailedRequest(`Today's attendance of ${a.daId}`, err);
          if (current) setAttendance((prev) => ({ ...prev, [a.daId]: null }));
        },
      );
    }
    return () => {
      current = false;
    };
  }, [showAttendance, rows]);

  const attendanceColumns: Column<Agent>[] = showAttendance
    ? [
        {
          key: "checkIn",
          header: "Check in",
          align: "center",
          className: "px-2 sm:px-3 text-center whitespace-nowrap",
          cell: (a) => {
            const today = a.today ?? (a.user ? attendance[a.daId] : null);
            if (today === undefined) return <span className="text-[12.5px] text-muted">…</span>;
            return (
              <span className="text-[13px] text-slate-700" title={today ? undefined : a.user ? "Attendance could not be loaded" : "No portal user for this DA"}>
                {today?.checkIn ?? "—"}
              </span>
            );
          },
        },
        {
          key: "checkOut",
          header: "Check out",
          align: "center",
          className: "px-2 sm:px-3 text-center whitespace-nowrap",
          cell: (a) => {
            const today = a.today ?? attendance[a.daId];
            return (
              <span className="text-[13px] text-slate-700" title={today?.hours ? `${today.hours} logged` : undefined}>
                {today?.checkOut ?? "—"}
              </span>
            );
          },
        },
      ]
    : [];

  // The whole team matching the search and filters (every page of GET /agents/my-team), with today's check in and
  // check out for the Supervisor and the Admin: from the rows themselves, else (an older backend) read per DA.
  const exportWholeTeam = async (format: ExportFormat) => {
    setExporting(true);
    setNotice(null);
    setExportError(null);
    try {
      const team = ownRowsFirst((await withRegistryFields(await listWholeTeam({ search: searchText || undefined, filters: apiFilters }))).map(apiAgentToAgent).map(nameAgent), isMe);
      const exported: ExportRow[] = await mapWithLimit(team, EXPORT_ATTENDANCE_CONCURRENCY, async (a) => {
        const row: ExportRow = { ...a, isMe: isMe(a) };
        if (!showAttendance || !a.user) return row;
        if (a.today) return row;
        if (attendance[a.daId] !== undefined) return { ...row, today: attendance[a.daId] };
        const today = await fetchTodayAttendance(a.user).catch((err: unknown) => {
          logFailedRequest(`Today's attendance of ${a.daId}`, err);
          return null;
        });
        return { ...row, today };
      });
      const missing = showAttendance ? exported.filter((r) => r.user && r.today === null).length : 0;
      downloadTable(format, `da-registry-${fileDate()}`, exported, showAttendance ? [...CSV_COLUMNS, ...ATTENDANCE_CSV_COLUMNS] : CSV_COLUMNS, "DA master registry");
      setNotice(
        `Exported all ${exported.length} agent${exported.length === 1 ? "" : "s"} matching the current search and filters (${formatLabel(format)})` +
          (showAttendance ? ` with today's check in and check out${missing ? `; attendance could not be read for ${missing}` : ""}.` : "."),
      );
    } catch (err) {
      setExportError(describeAgentError(err));
    } finally {
      setExporting(false);
    }
  };

  const columns: Column<Agent>[] = [
    {
      key: "sNo",
      header: "S. No.",
      align: "center",
      className: "w-12 sm:w-14 px-2 sm:px-3 text-center whitespace-nowrap",
      cell: (_a, index) => (
        <span className="text-[13px] font-medium text-slate-500">
          {(page - 1) * pageSize + index + 1}
        </span>
      ),
    },
    {
      // As on My Farmers: avatar, the name, and the DA-ID underneath.
      key: "name",
      header: "Development Agent",
      className: "whitespace-nowrap px-2.5 sm:px-3.5",
      cell: (a) => (
        <PersonCell
          name={a.fullName}
          subtitle={a.daId}
          badge={isMe(a) && <Pill tone="green">You</Pill>}
          renderName={
            isDA
              ? undefined
              : (name) => (
                  <Link href={`/agents/${a.daId}`} className="hover:text-brand-green">
                    {name}
                  </Link>
                )
          }
        />
      ),
    },
    {
      key: "fayda",
      header: "Fayda ID",
      className: "whitespace-nowrap px-2.5 sm:px-3.5",
      cell: (a) => <span className="whitespace-nowrap font-mono text-[12.5px] text-slate-600">{a.faydaId}</span>,
    },
    {
      // Specialisation in place of Education Tier.
      key: "specialisation",
      header: <FilterDropdown label="Specialisation" allLabel="All specialisations" options={specialisationOptions} selected={filters.specialisation} onApply={setFilter("specialisation")} />,
      align: "center",
      className: "px-2 sm:px-3 text-center whitespace-nowrap",
      cell: (a) => <span className="whitespace-nowrap text-[13px] text-slate-700">{a.specialisation}</span>,
    },
    {
      key: "kebele",
      header: <FilterDropdown label="Assigned Kebele" allLabel="All kebeles" options={kebeleOptions} selected={filters.kebele} onApply={setFilter("kebele")} />,
      className: "px-2.5 sm:px-3.5 whitespace-nowrap",
      cell: (a) => (
        a.kebele === UNASSIGNED ? (
          <span className="text-subtle text-[13px]">Unassigned</span>
        ) : (
          <span className="whitespace-nowrap text-[13px] font-medium text-ink leading-tight">
            {a.kebele}
            <span className="block text-[11.5px] font-normal text-muted">{a.woreda}</span>
          </span>
        )
      ),
    },
    {
      key: "farmers",
      header: "Farmer Count",
      align: "center",
      className: "px-2 sm:px-3 text-center whitespace-nowrap",
      cell: (a) => <span className="text-[13px] text-slate-700">{a.farmerCount.toLocaleString()}</span>,
    },
    ...attendanceColumns,
    // A DA cannot open the /agents pages, so their grid has no Action column.
    ...(isDA
      ? []
      : [
          {
            key: "actions",
            header: "Action",
            align: "center" as const,
            className: "px-2.5 sm:px-4 text-center whitespace-nowrap",
            cell: (a: Agent) => (
              <div className="flex items-center justify-center" onClick={(e) => e.stopPropagation()}>
                <RowMenu
                  openOnHover
                  label={`Actions for ${a.fullName}`}
                  items={[
                    { label: "View", icon: MENU_ICONS.view, href: `/agents/${a.daId}` },
                    { label: "Attendance", icon: MENU_ICONS.calendar, href: `/performance/teams/attendance?agent=${encodeURIComponent(a.daId)}` },
                  ]}
                />
              </div>
            ),
          },
        ]),
  ];

  return (
    <>
      <AgentsPageHeader
        actions={
          <div className="flex items-center flex-wrap sm:flex-nowrap gap-2 sm:gap-2.5">
            {isDA && (
              <Link
                href="/advisors"
                className="inline-flex shrink-0 whitespace-nowrap h-9 sm:h-10 items-center justify-center gap-2 rounded-xl bg-brand-green px-3 sm:px-4 text-[12.5px] sm:text-[13.5px] font-semibold text-white transition-colors hover:bg-brand-green-dark shadow-xs"
              >
                Advisors
              </Link>
            )}
            {canImport && (
              <button
                type="button"
                onClick={() => setImportOpen(true)}
                className="inline-flex shrink-0 whitespace-nowrap h-9 sm:h-10 items-center justify-center gap-2 rounded-xl bg-brand-green px-3 sm:px-4 text-[12.5px] sm:text-[13.5px] font-semibold text-white transition-colors hover:bg-brand-green-dark shadow-xs"
              >
                Import agents
              </button>
            )}
            <ExportButton
              icon={false}
              label={exporting ? "Exporting…" : "Export"}
              disabled={exporting || rows.length === 0}
              className="h-9 sm:h-10 rounded-xl text-[12.5px] sm:text-[13.5px]"
              onExport={exportWholeTeam}
            />
            {/* The Admin reports to nobody (the registry empties an Admin's reports_to): no chip for them. */}
            {reportsToName && role !== "Admin" && (
              <span className="inline-flex h-9 sm:h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3 text-[12.5px] sm:text-[13.5px] text-muted shadow-xs">
                Reports to <span className="font-semibold text-ink">{reportsToName}</span>
              </span>
            )}
          </div>
        }
      />

      <Card className="overflow-hidden p-0 shadow-card">
        {/* Toolbar */}
        <div className="flex flex-col gap-3 px-3.5 py-3 sm:px-5 sm:py-4 md:flex-row md:items-center md:justify-between">
          <div className="flex shrink-0 items-center gap-2.5">
            <h2 className="whitespace-nowrap text-[15px] sm:text-[17px] font-semibold text-ink">{isDA ? "Team members" : "Master registry"}</h2>
            {loaded && !loaded.error && !loading && (
              <span className="text-[12.5px] sm:text-[13px] text-muted">{loaded.total.toLocaleString()} in your {isDA ? "Kebele" : "scope"}</span>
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

        {loaded?.error && !loading && (
          <Banner tone="error" title="Agents could not be loaded" className="mx-4 mb-3">
            {loaded.error}
          </Banner>
        )}
        {notice && <Banner tone="success" className="mx-4 mb-3" onDismiss={() => setNotice(null)}>{notice}</Banner>}
        {exportError && <Banner tone="error" title="Export failed" className="mx-4 mb-3" onDismiss={() => setExportError(null)}>{exportError}</Banner>}

        <div>
          <DataTable
            itemLabel="DA identifiers"
            columns={columns}
            rows={rows}
            rowKey={(a) => a.daId}
            minWidth="min-w-[1060px] xl:min-w-full"
            paginate={false}
            state={loading ? "loading" : loaded?.error ? "error" : "ready"}
            onRetry={() => setAttempt((n) => n + 1)}
            onRowClick={isDA ? undefined : (a) => router.push(`/agents/${a.daId}`)}
            emptyTitle={searchText || activeFilterCount > 0 ? "No agents match the search or filters" : isDA ? "No agents in your Kebele" : "No agents in your scope"}
            emptyHint={searchText || activeFilterCount > 0 ? "Clear a filter or try a different search." : isDA ? "Your Kebele colleagues appear here once the DA Registry posts you and them to a Kebele." : "Agents appear here once the DA Registry publishes records in your Region or Woreda."}
          />
          {!loading && !loaded?.error && loaded && loaded.total > 0 && (
            <TablePagination
              page={page}
              pageSize={pageSize}
              total={loaded.total}
              itemLabel="agents"
              onPageChange={setPage}
              onPageSizeChange={(size: number) => {
                setPageSize(size);
                setPage(1);
              }}
            />
          )}
        </div>

        <AdvancedFiltersDrawer
          isOpen={isFiltersOpen}
          onClose={() => setIsFiltersOpen(false)}
          fields={filterFields}
          filters={filters}
          showDateRange={false}
          onApply={(next) => {
            const picked = Object.fromEntries((Object.keys(EMPTY) as (keyof Filters)[]).map((key) => [key, next[key] ?? new Set<string>()])) as Filters;
            const sameSet = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((v) => b.has(v));
            applyFilters(picked, (Object.keys(EMPTY) as (keyof Filters)[]).filter((key) => !sameSet(picked[key], filters[key])));
          }}
        />
      </Card>

      {/* §4.1 Intake — bulk import is one of only two entry paths (no manual Add DA). */}
      <ImportAgentsModal
        isOpen={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={(imported) => {
          setNotice(importNotice(imported));
          setAttempt((n) => n + 1);
        }}
      />
    </>
  );
}
