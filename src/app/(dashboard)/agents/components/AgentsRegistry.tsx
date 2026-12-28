"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { AgentsPageHeader, apiAgentToAgent, describeAgentError, facetsOf, importStatusLabel, includeAttendanceFor, listDaAgents, listWholeTeam, ownRowsFirst, useAgentCodeNames, useReportsTo, type ApiAgent, type Agent, type AgentFilters, type TodayAttendance, type AgentFacets, type AgentImport } from "@/features/agents";
import { areaFilterFields, pruneAreaFilter, toAreaFilter, useAreaNames, useAreaOptions, useOwnArea, type AreaFilterField, type AreaFilterSelection, type AreaLevel } from "@/features/geo";
import { useMyProfile } from "@/features/profile";
import { searchPlaceholder } from "@/lib/search";
import { fileDate, type CsvColumn } from "@/lib/download";
import { downloadTable, formatLabel, type ExportFormat } from "@/lib/export";
import { ImportAgentsModal } from "./ImportAgentsModal";

const SEARCH_DEBOUNCE_MS = 400;
/** The filters the registry sends: the list API's filters, with the Zone (sent, though the list's facets do not count it). */
type AgentListFilters = AgentFilters & { zone?: string[] };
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

const importNotice = (imported: AgentImport) =>
  `${imported.file_name ?? "The file"} was handed to the DA Registry (${imported.rows ?? "?"} agents, ${importStatusLabel(imported.status).toLowerCase()}${imported.registry_import_id ? `, registry import ${imported.registry_import_id}` : ""}). Rows it accepts wait for its two-stage approval; rows it refuses appear under Import exceptions.`;

// The backend searches DA-ID and name and applies every filter, so filters reach every page, not just this one.
const SEARCH_PLACEHOLDER = searchPlaceholder(["DA-ID", "Full Name"]);

interface Filters extends FilterSelection {
  region: Set<string>;
  zone: Set<string>;
  woreda: Set<string>;
  kebele: Set<string>;
  specialisation: Set<string>;
}
const EMPTY: Filters = { region: new Set(), zone: new Set(), woreda: new Set(), kebele: new Set(), specialisation: new Set() };
/** The drawer's selections as Filters: every key, empty where the drawer does not list the field. */
const pickFilters = (next: FilterSelection): Filters => Object.fromEntries((Object.keys(EMPTY) as (keyof Filters)[]).map((key) => [key, next[key] ?? new Set<string>()])) as Filters;
// Picking a Region resets the Zones, Woredas and Kebeles under it; picking a Zone resets its Woredas and Kebeles; picking a Woreda resets the Kebeles.
const DEPENDENTS: Partial<Record<keyof Filters, (keyof Filters)[]>> = {
  region: ["zone", "woreda", "kebele"],
  zone: ["woreda", "kebele"],
  woreda: ["kebele"],
};

/**
 * The Specialisation options: every specialisation of the Master Data list, each with how many DAs on the list have it
 * (0 when none). A value the list does not name stays as the facets give it, and a chosen one stays even when absent.
 */
const specialisationOptionsFor = (facets: AgentFacets, master: { code: string; name: string }[], selected: Set<string>): FilterOption[] => {
  const counts = new Map((facets.specialisation ?? []).map((f) => [f.value, f.count]));
  const options: FilterOption[] = master.map(({ code, name }) => ({ value: code, label: name, count: counts.get(code) ?? 0 }));
  for (const f of facets.specialisation ?? []) if (!options.some((o) => o.value === f.value)) options.push({ value: f.value, label: f.label, count: f.count });
  for (const value of selected) if (!options.some((o) => o.value === value)) options.push({ value, label: value, count: 0 });
  return options;
};

// FR-02 §3.2.1–3.2.2: the registry columns (without Active Status, Approval Status, Last Updated and the access
// toggle, left out on request), combinable/resettable filters, search by DA-ID or name. Rows come from
// the DA Hierarchy through POST /da-services/da-agents (the Development Agents the caller may see): one page per call,
// with the search, the filters and the paging applied by the server. The filter menus' options are counted over the
// whole list, read once when a menu or the Advanced Filters opens; Export reads every matching DA. The
// Supervisor and the Admin also get each DA's check in / check out today. A DA (My Teams) gets the same grid, read-only:
// no row links (the /agents pages are closed to DAs), no import, and their own row marked "You".
export function AgentsRegistry() {
  const router = useRouter();
  const role = useAuthStore((s) => s.role);
  // Bulk import needs the registry's Intake Officer role, which only the OAN Administrator holds.
  const isDA = role === "DA";
  // The Supervisor's My Teams and the Admin's Agents list show each DA's check-in and check-out time today.
  const showAttendance = includeAttendanceFor(role);
  const profileDaId = useAuthStore((s) => s.profile?.daId ?? null);
  // The area of the shared rule (useOwnArea): the levels /me gives are the user's own, applied to every list and left out
  // of the Advanced Filters; the levels /me does not give are filters, with their options read from the geo Master Data.
  const own = useOwnArea();
  const ownLevels = own.levels;
  const lockedCodes = useMemo(
    () => ({
      region: own.fixed.region ?? null,
      zone: own.fixed.zone ?? null,
      woreda: own.fixed.woreda ?? null,
      kebele: own.fixed.kebele ?? null,
    }),
    [own],
  );
  const myEmail = useAuthStore((s) => s.user?.email || s.user?.id || "").toLowerCase();
  // /me sends no DA-ID, so the signed-in user's own DA-ID comes from GET /profile/my_profile (shared, cached), which
  // also names (by DA-ID) whom they report to: the last fallback for "Reports to", for every role.
  // Read for the DA-ID and the boss only: the Admin's grid shows neither (its "You" mark matches by login email).
  const myProfile = useMyProfile(role !== "Admin")?.profile;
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
  const [pageSize, setPageSize] = useState(PAGE_SIZES[0]);
  const [attempt, setAttempt] = useState(0);
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);
  // What the open Advanced Filters holds, not yet applied (null while it is closed): a Zone's options follow the Region
  // chosen in the drawer, so they read the draft, not only the applied filters.
  const [draftFilters, setDraftFilters] = useState<Filters | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  // The server-side filters as the request sends them (lists of codes); a change of any of them is a new request.
  const serverFilters = useMemo<AgentListFilters>(
    () => ({
      region: lockedCodes.region ? [lockedCodes.region] : [...filters.region],
      zone: lockedCodes.zone ? [lockedCodes.zone] : [...filters.zone],
      woreda: lockedCodes.woreda ? [lockedCodes.woreda] : [...filters.woreda],
      kebele: lockedCodes.kebele ? [lockedCodes.kebele] : [...filters.kebele],
      specialisation: [...filters.specialisation],
    }),
    [filters, lockedCodes],
  );
  const filterKey = JSON.stringify(serverFilters);

  // The page on screen: POST /da-services/da-agents with the search, the filters and the paging. The server applies all
  // of them, so a page is one call; a response to an older request is dropped.
  const requestKey = JSON.stringify([attempt, searchText, filterKey, page, pageSize]);
  const [pageRead, setPageRead] = useState<{ key: string; agents: ApiAgent[]; total: number } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    const key = JSON.stringify([attempt, searchText, filterKey, page, pageSize]);
    listDaAgents({ search: searchText, filters: JSON.parse(filterKey) as AgentListFilters, limit: pageSize, start: (page - 1) * pageSize })
      .then(({ agents, total }) => {
        if (!current) return;
        setPageRead({ key, agents, total });
        setLoadError(null);
      })
      .catch((err: unknown) => current && setLoadError(describeAgentError(err)));
    return () => {
      current = false;
    };
  }, [attempt, searchText, filterKey, page, pageSize]);
  const pageLoaded = pageRead?.key === requestKey ? pageRead : null;

  // The filter menus' options and counts come from the whole list, read once when a menu or the Advanced Filters opens
  // (not on page load). Reset after an import, when the list changes.
  const [facetAgents, setFacetAgents] = useState<ApiAgent[] | null>(null);
  const facetsAsked = useRef(false);
  const loadFacets = useCallback(() => {
    if (facetsAsked.current) return;
    facetsAsked.current = true;
    listWholeTeam()
      .then((agents) => setFacetAgents(agents))
      .catch(() => {
        // Not kept: the next open asks again.
        facetsAsked.current = false;
      });
  }, []);
  useEffect(() => {
    if (isFiltersOpen) loadFacets();
  }, [isFiltersOpen, loadFacets]);
  const areaNames = useAreaNames((facetAgents ?? []).flatMap((a) => [a.region, a.woreda, a.kebele]));
  const facets: AgentFacets = useMemo(() => facetsOf(facetAgents ?? [], (code) => areaNames[code] ?? code), [facetAgents, areaNames]);

  // da-agents rows carry area codes only: the page's Region, Woreda and Kebele names come from the geo lists.
  const pageAgents = useMemo(() => pageLoaded?.agents ?? [], [pageLoaded]);
  const pageAreaNames = useAreaNames(pageAgents.flatMap((a) => [a.region, a.woreda, a.kebele]));
  const loaded = useMemo(
    () =>
      pageLoaded || loadError
        ? {
            error: loadError,
            total: pageLoaded?.total ?? 0,
            rows: pageAgents.map((a) =>
              apiAgentToAgent({
                ...a,
                region_name: a.region_name ?? (a.region ? pageAreaNames[a.region] : undefined) ?? null,
                woreda_name: a.woreda_name ?? (a.woreda ? pageAreaNames[a.woreda] : undefined) ?? null,
                kebele_name: a.kebele_name ?? (a.kebele ? pageAreaNames[a.kebele] : undefined) ?? null,
              }),
            ),
          }
        : null,
    [pageLoaded, pageAgents, loadError, pageAreaNames],
  );

  // One request per pause in typing, not per key press.
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearchText(query.trim());
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query]);

  // "Reports to": the fallbacks of useReportsTo (the DA Hierarchy tree, then my_profile), once the list has answered.
  const reportsToName = useReportsTo({ ready: pageLoaded !== null && !loadError, teamBossName: null, isDA, profileBossId });

  const loading = pageLoaded === null && loadError === null;
  // A specialisation comes as its DA_SPECIALISATION code; the grid, the filter and the export show its name.
  const { nameAgent, specialisations } = useAgentCodeNames();
  const source = useMemo(() => (loading || !loaded ? [] : loaded.rows.map((agent) => nameAgent(agent))), [loading, loaded, nameAgent]);

  const activeFilterCount = Object.values(filters).filter((set) => set.size > 0).length;

  // Any filter change starts again from page 1; a Region, Zone or Woreda change resets the areas under it.
  const applyFilters = (next: Filters, changed: (keyof Filters)[]) => {
    const reset = changed.flatMap((key) => DEPENDENTS[key] ?? []).filter((key) => !changed.includes(key));
    setFilters({ ...next, ...Object.fromEntries(reset.map((key) => [key, new Set<string>()])) });
    setPage(1);
  };
  const setFilter = (key: keyof Filters) => (next: Set<string>) => applyFilters({ ...filters, [key]: next }, [key]);

  // The area filters (Region, Zone, Woreda, Kebele) read their options from the geo Master Data, each under what is chosen
  // one level up (useAreaOptions), the same as My Farmers: not only the areas of the agents on this list.
  const shown = draftFilters ?? filters;
  const areaSelection: AreaFilterSelection = { region: shown.region, zone: shown.zone, woreda: shown.woreda, kebele: shown.kebele };
  const areaOptions = useAreaOptions(ownLevels, areaSelection, own.fixed);
  const areaFields = areaFilterFields(ownLevels, areaSelection, areaOptions);
  const areaField = (level: AreaLevel) => areaFields.find((f) => f.key === level);
  const kebeleOptions = areaField("kebele")?.options ?? [];
  const specialisationOptions = specialisationOptionsFor(facets, specialisations, filters.specialisation);
  // A level /me gives is the user's own: applied to the list, and no input for it. A level /me does not give is an input.
  // Region, Zone and Woreda show for the Admin (every DA) or when the choice spans more than one; the Kebele always shows.
  const showArea = (field: AreaFilterField) => field.key === "kebele" || role === "Admin" || field.options.length > 1;
  const filterFields: FilterFieldConfig[] = [
    ...areaFields.filter(showArea),
    { key: "specialisation", label: "Specialisation", allLabel: "All specialisations", placeholder: "All", options: specialisationOptions },
  ];

  // The signed-in user's own row goes to the top of the page on screen (the server sends the rows in its own order).
  const rows = useMemo(() => ownRowsFirst(source, isMe), [source, isMe]);

  // Today's punches: the list carries check_in / check_out for the Supervisor and the Admin (the include_attendance flag),
  // so no attendance is read per DA.
  const attendanceColumns: Column<Agent>[] = showAttendance
    ? [
        {
          key: "checkIn",
          header: "Check in",
          align: "center",
          className: "px-2 sm:px-3 text-center whitespace-nowrap",
          cell: (a) => (
            <span className="text-[13px] text-slate-700" title={a.today?.hours ? `${a.today.hours} logged` : undefined}>
              {a.today?.checkIn ?? "—"}
            </span>
          ),
        },
        {
          key: "checkOut",
          header: "Check out",
          align: "center",
          className: "px-2 sm:px-3 text-center whitespace-nowrap",
          cell: (a) => (
            <span className="text-[13px] text-slate-700">{a.today?.checkOut ?? "—"}</span>
          ),
        },
      ]
    : [];

  // The whole list matching the search and filters (every page of POST /da-services/da-agents), with today's check in
  // and check out for the Supervisor and the Admin.
  const exportWholeTeam = async (format: ExportFormat) => {
    setExporting(true);
    setNotice(null);
    setExportError(null);
    try {
      // Every DA matching the search and filters: read for the export (every page), not the page on screen.
      const agents = (await listWholeTeam({ search: searchText, filters: serverFilters })).map(apiAgentToAgent).map((agent) => nameAgent(agent));
      const exported: ExportRow[] = ownRowsFirst(agents, isMe).map((a) => ({ ...a, isMe: isMe(a) }));
      downloadTable(format, `da-registry-${fileDate()}`, exported, showAttendance ? [...CSV_COLUMNS, ...ATTENDANCE_CSV_COLUMNS] : CSV_COLUMNS, "DA master registry");
      setNotice(
        `Exported all ${exported.length} agent${exported.length === 1 ? "" : "s"} matching the current search and filters (${formatLabel(format)})` +
          (showAttendance ? " with today's check in and check out." : "."),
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
      header: <FilterDropdown label="Specialisation" allLabel="All specialisations" options={specialisationOptions} selected={filters.specialisation} onApply={setFilter("specialisation")} onOpen={loadFacets} />,
      align: "center",
      className: "px-2 sm:px-3 text-center whitespace-nowrap",
      cell: (a) => <span className="whitespace-nowrap text-[13px] text-slate-700">{a.specialisation}</span>,
    },
    {
      key: "kebele",
      header: ownLevels.includes("kebele") ? <FilterDropdown label="Assigned Kebele" allLabel="All kebeles" options={kebeleOptions} selected={filters.kebele} onApply={setFilter("kebele")} onOpen={loadFacets} single /> : "Assigned Kebele",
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
              <div className="flex items-center justify-center" role="presentation" onClick={(e) => e.stopPropagation()}>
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
            {/* Every role that opens this page may read the advisor directory (DA Advisor read permission). */}
            <Link
              href="/advisors"
              className="inline-flex shrink-0 whitespace-nowrap h-9 sm:h-10 items-center justify-center gap-2 rounded-xl bg-brand-green px-3 sm:px-4 text-[12.5px] sm:text-[13.5px] font-semibold text-white transition-colors hover:bg-brand-green-dark shadow-xs"
            >
              Advisors
            </Link>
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
            showCount={false}
            state={loading ? "loading" : loaded?.error ? "error" : "ready"}
            onRetry={() => {
              setLoadError(null);
              setAttempt((n) => n + 1);
            }}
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

        {/* normalize: a Region, Zone or Woreda unticked in the drawer drops the areas under it (pruneAreaFilter), as on My Farmers. */}
        <AdvancedFiltersDrawer
          isOpen={isFiltersOpen}
          onClose={() => {
            setIsFiltersOpen(false);
            setDraftFilters(null);
          }}
          fields={filterFields}
          filters={filters}
          showDateRange={false}
          normalize={(next) => ({ ...next, ...pruneAreaFilter(toAreaFilter(next)) })}
          onDraftChange={(next) => setDraftFilters(pickFilters(next))}
          onApply={(next) => {
            const picked = pickFilters(next);
            const sameSet = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((v) => b.has(v));
            setDraftFilters(null);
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
          // The page and the filter options both come from the list that changed.
          facetsAsked.current = false;
          setFacetAgents(null);
          setAttempt((n) => n + 1);
        }}
      />
    </>
  );
}
