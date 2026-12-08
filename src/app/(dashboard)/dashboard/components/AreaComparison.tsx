"use client";

import { useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/Card";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Dropdown } from "@/components/ui/Dropdown";
import { FilterDropdown, type FilterOption } from "@/components/ui/FilterDropdown";
import { Pill, type PillTone } from "@/components/ui/Pill";
import { SearchInput } from "@/components/ui/SearchInput";
import { PAGE_SIZES, TablePagination } from "@/components/ui/TablePagination";
import { listMyTeam } from "@/features/agents";
import type { KebeleCoverage } from "@/features/assignments";
import { formatDateTime, STATUS_TONE, type KebeleStatus } from "@/features/dashboard";
import { listKbGeo, type KbGeo } from "@/features/communication";
import { countKebeleFarmers, listFarmers } from "@/features/farmers";
import { GRIEVANCE_PAGE_MAX, listGrievances, type ApiGrievance } from "@/features/grievances";
import { mapWithLimit } from "@/lib/async";
import { cn } from "@/lib/utils";

/** Counts read at once for the areas on the page. */
const COUNT_CONCURRENCY = 4;
/** Grievance pages read at most for the per-area count (GRIEVANCE_PAGE_MAX each). */
const GRIEVANCE_PAGES_MAX = 20;

type SortKey = "grievances" | "name";

const STATUSES: KebeleStatus[] = ["On track", "Watch", "At risk"];
const COVERAGE_STATES: KebeleCoverage["coverage"][] = ["Full", "Agent on leave", "Flagged", "Uncovered"];
const COVERAGE_TONE: Record<KebeleCoverage["coverage"], PillTone> = { Full: "green", "Agent on leave": "amber", Flagged: "amber", Uncovered: "red" };
const BAR_COLOUR: Record<KebeleStatus, string> = { "On track": "bg-brand-green", Watch: "bg-orange-600", "At risk": "bg-danger" };
const TRACK_COLOUR: Record<KebeleStatus, string> = { "On track": "bg-green-100", Watch: "bg-yellow-100", "At risk": "bg-red-50" };
const PCT_COLOUR: Record<KebeleStatus, string> = { "On track": "text-brand-green", Watch: "text-orange-600", "At risk": "text-danger" };

/**
 * What the Supervisor's dashboard knows of a Kebele besides the counts: its programme health (GET /dashboard/summary:
 * visit %, last sync, status) and its coverage (GET /assignments/coverage). Keyed by Kebele code.
 */
export interface KebeleExtra {
  name: string;
  health: { visitPct: number; lastSync: string | null; status: KebeleStatus } | null;
  coverage: KebeleCoverage["coverage"] | null;
}

interface AreaRow {
  code: string;
  name: string;
  /** The line under the name: the Woreda's Zone, or the Kebele's Woreda. */
  sub: string;
}

/** An area's counts: a number, null when its read failed, missing while it is read. Kebeles only for a Woreda. */
interface AreaCounts {
  farmers: number | null;
  agents: number | null;
  kebeles?: number | null;
}

const settled = async (read: Promise<number | null>): Promise<number | null> => read.catch(() => null);

/** Farmers, Kebeles and Agents of one Woreda: GET /farmers by woreda_code, the geo Master Data, GET /agents/my-team. */
async function countWoreda(code: string): Promise<AreaCounts> {
  const [farmers, kebeles, agents] = await Promise.all([
    settled(listFarmers({ pageSize: 1, filterBy: { woreda_code: { in: [code] } } }).then((p) => p.total)),
    settled(listKbGeo("kebele", code).then((rows) => rows.length)),
    settled(listMyTeam({ filters: { woreda: [code] }, limit: 1 }).then((t) => t.total)),
  ]);
  return { farmers, kebeles, agents };
}

/** Farmers and Agents of one Kebele: GET /farmers by kebele_code (as My Farmers counts them), GET /agents/my-team. */
async function countKebele(code: string): Promise<AreaCounts> {
  const [farmers, agents] = await Promise.all([
    settled(countKebeleFarmers(code)),
    settled(listMyTeam({ filters: { kebele: [code] }, limit: 1 }).then((t) => t.total)),
  ]);
  return { farmers, agents };
}

/** Grievances per area code (`codeOf` picks the Woreda or the Kebele), from the grievance list, newest first. */
async function countGrievances(codeOf: (g: ApiGrievance) => string | null | undefined): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (let page = 1; page <= GRIEVANCE_PAGES_MAX; page++) {
    const { items, total } = await listGrievances({ page, pageSize: GRIEVANCE_PAGE_MAX });
    for (const g of items) {
      const code = codeOf(g);
      if (code) counts[code] = (counts[code] ?? 0) + 1;
    }
    if (items.length < GRIEVANCE_PAGE_MAX || page * GRIEVANCE_PAGE_MAX >= total) break;
  }
  return counts;
}

/** The Woredas of a Region, through its Zones; each with its Zone underneath. */
async function woredasOf(region: string): Promise<AreaRow[]> {
  const zones = await listKbGeo("zone", region);
  const perZone = await mapWithLimit(zones, COUNT_CONCURRENCY, async (z) => (await listKbGeo("woreda", z.code)).map((w) => ({ code: w.code, name: w.name, sub: `${z.name} Zone` })));
  return perZone.flat().sort((a, b) => a.name.localeCompare(b.name));
}

/** The Supervisor's extra columns: Visit % (with its bar), Last sync, Status and Coverage, the last two filterable. */
function extraColumns(
  extra: Record<string, KebeleExtra>,
  statusFilter: Set<string>,
  coverageFilter: Set<string>,
  onStatus: (next: Set<string>) => void,
  onCoverage: (next: Set<string>) => void,
): Column<AreaRow>[] {
  const all = Object.values(extra);
  const statusOptions: FilterOption[] = STATUSES.map((st) => ({ value: st, label: st, count: all.filter((e) => e.health?.status === st).length }));
  const coverageOptions: FilterOption[] = COVERAGE_STATES.map((st) => ({ value: st, label: st, count: all.filter((e) => e.coverage === st).length }));
  return [
    {
      key: "visit",
      header: "Visit %",
      className: "px-2.5 sm:px-3.5 whitespace-nowrap",
      cell: (a) => {
        const h = extra[a.code]?.health;
        return h ? (
          <div className="flex items-center gap-3">
            <div className={cn("h-2 w-24 overflow-hidden rounded-full", TRACK_COLOUR[h.status])}>
              <div className={cn("h-full rounded-full", BAR_COLOUR[h.status])} style={{ width: `${h.visitPct}%` }} />
            </div>
            <span className={cn("text-[13px] font-semibold", PCT_COLOUR[h.status])}>{h.visitPct}%</span>
          </div>
        ) : (
          <span className="text-[13px] text-subtle">—</span>
        );
      },
    },
    {
      key: "sync",
      header: "Last sync",
      align: "center",
      className: "px-2 sm:px-3 text-center whitespace-nowrap",
      cell: (a) => <span className="text-[13px] text-slate-700">{formatDateTime(extra[a.code]?.health?.lastSync ?? null) ?? "—"}</span>,
    },
    {
      key: "status",
      header: <FilterDropdown label="Status" allLabel="All statuses" options={statusOptions} selected={statusFilter} onApply={onStatus} />,
      align: "center",
      className: "px-2 sm:px-3 text-center whitespace-nowrap",
      cell: (a) => {
        const h = extra[a.code]?.health;
        return h ? <Pill tone={STATUS_TONE[h.status]}>{h.status}</Pill> : <span className="text-[13px] text-subtle">—</span>;
      },
    },
    {
      key: "coverage",
      header: <FilterDropdown label="Coverage" allLabel="All coverage states" options={coverageOptions} selected={coverageFilter} onApply={onCoverage} />,
      align: "center",
      className: "px-2 sm:px-3 text-center whitespace-nowrap",
      cell: (a) => {
        const c = extra[a.code]?.coverage;
        return c ? <Pill tone={COVERAGE_TONE[c] ?? "slate"}>{c}</Pill> : <span className="text-[13px] text-subtle">—</span>;
      },
    },
  ];
}

const countText = (value: number | null | undefined) => (value === undefined ? "…" : value === null ? "—" : value.toLocaleString());

type AreaComparisonProps =
  /**
   * A Region's Woredas side by side, with their Farmers, Kebeles, Agents and Grievances. The Admin picks the Region;
   * an Executive's own `region` is fixed (no picker).
   */
  | { level: "woreda"; region?: string }
  /**
   * Supervisor: the Kebeles of their own Woreda side by side, with their Farmers, Agents and Grievances, and from
   * `extra` their Visit %, Last sync, Status and Coverage (a Kebele only `extra` knows of is listed too).
   */
  | { level: "kebele"; woreda: string; woredaName?: string; extra?: Record<string, KebeleExtra> };

/**
 * Areas side by side, all from the APIs (no sample data): a Region's Woredas for the Admin, a Woreda's Kebeles for the
 * Supervisor. The areas come from the geo Master Data; each area on the page gets its Farmers (GET /farmers),
 * Agents (GET /agents/my-team) and, for a Woreda, its Kebeles; Grievances are counted from the grievance list, so
 * the table can be sorted by them. Searchable by name, sorted by Grievances or Name, paged.
 */
export function AreaComparison(props: AreaComparisonProps) {
  const isWoreda = props.level === "woreda";
  const fixedWoreda = props.level === "kebele" ? props.woreda : "";
  const fixedWoredaName = props.level === "kebele" ? (props.woredaName ?? props.woreda) : "";
  const unit = isWoreda ? "Woreda" : "Kebele";
  const extra = props.level === "kebele" ? props.extra : undefined;
  const fixedRegion = props.level === "woreda" ? (props.region ?? "") : "";
  const [statusFilter, setStatusFilter] = useState<Set<string>>(new Set());
  const [coverageFilter, setCoverageFilter] = useState<Set<string>>(new Set());

  const [regions, setRegions] = useState<KbGeo[] | null>(null);
  const [regionsError, setRegionsError] = useState<string | null>(null);
  const [pickedRegion, setRegion] = useState("");
  const region = fixedRegion || pickedRegion;
  /** The parent the rows were read for (a Region code, or the Woreda code). */
  const parent = isWoreda ? region : fixedWoreda;
  const [areas, setAreas] = useState<{ parent: string; rows: AreaRow[]; error: string | null } | null>(null);
  const [counts, setCounts] = useState<Record<string, AreaCounts>>({});
  const [grievances, setGrievances] = useState<Record<string, number> | null | "error">(null);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("name");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0]);

  // Admin: the Regions, once; the first one is picked.
  useEffect(() => {
    if (!isWoreda) return;
    let current = true;
    listKbGeo("region", "ET").then(
      (rows) => {
        if (!current) return;
        setRegions(rows);
        setRegion((r) => r || rows[0]?.code || "");
      },
      (err: unknown) => current && setRegionsError(err instanceof Error ? err.message : "Could not load the Regions."),
    );
    return () => {
      current = false;
    };
  }, [isWoreda]);

  // The rows: the Region's Woredas, or the Woreda's Kebeles.
  useEffect(() => {
    if (!parent) return;
    let current = true;
    const read = isWoreda
      ? woredasOf(parent)
      : listKbGeo("kebele", parent).then((rows) => rows.map((k) => ({ code: k.code, name: k.name, sub: `${fixedWoredaName} Woreda` })));
    read.then(
      (rows) => current && setAreas({ parent, rows, error: null }),
      (err: unknown) => current && setAreas({ parent, rows: [], error: err instanceof Error ? err.message : `Could not load the ${unit}s.` }),
    );
    return () => {
      current = false;
    };
  }, [parent, isWoreda, fixedWoredaName, unit]);

  // Grievances per area, once.
  useEffect(() => {
    let current = true;
    countGrievances((g) => (isWoreda ? g.woreda_code : g.kebele_code)).then(
      (byArea) => current && setGrievances(byArea),
      () => current && setGrievances("error"),
    );
    return () => {
      current = false;
    };
  }, [isWoreda]);

  const noParent = !parent;
  const loading = !regionsError && !noParent && (!areas || areas.parent !== parent);
  const grievancesOf = (code: string): number | null | undefined => (grievances === "error" ? null : grievances === null ? undefined : (grievances[code] ?? 0));

  const filtered = useMemo(() => {
    const read = areas && areas.parent === parent ? areas.rows : [];
    // A Kebele the dashboard summary or coverage lists but the Master Data does not is listed as well.
    const known = new Set(read.map((a) => a.code));
    const onlyExtra = Object.entries(extra ?? {})
      .filter(([code]) => !known.has(code))
      .map(([code, e]) => ({ code, name: e.name || code, sub: `${fixedWoredaName} Woreda` }));
    const all = onlyExtra.length ? [...read, ...onlyExtra].sort((a, b) => a.name.localeCompare(b.name)) : read;
    const q = query.trim().toLowerCase();
    const rows = all.filter(
      (a) =>
        (!q || a.name.toLowerCase().includes(q) || a.sub.toLowerCase().includes(q)) &&
        (statusFilter.size === 0 || (!!extra?.[a.code]?.health && statusFilter.has(extra[a.code].health!.status))) &&
        (coverageFilter.size === 0 || (!!extra?.[a.code]?.coverage && coverageFilter.has(extra[a.code].coverage!))),
    );
    if (sort === "name") return rows;
    const g = grievances && grievances !== "error" ? grievances : {};
    return [...rows].sort((a, b) => (g[b.code] ?? 0) - (g[a.code] ?? 0) || a.name.localeCompare(b.name));
  }, [areas, parent, query, sort, grievances, extra, fixedWoredaName, statusFilter, coverageFilter]);

  const pageRows = filtered.slice((page - 1) * pageSize, page * pageSize);

  // Counts for the areas on this page, each read once.
  const todoKey = pageRows.map((a) => a.code).filter((code) => !counts[code]).join("|");
  useEffect(() => {
    if (!todoKey) return;
    let current = true;
    const count = isWoreda ? countWoreda : countKebele;
    mapWithLimit(todoKey.split("|"), COUNT_CONCURRENCY, async (code) => [code, await count(code)] as const).then(
      (pairs) => current && setCounts((prev) => ({ ...prev, ...Object.fromEntries(pairs) })),
    );
    return () => {
      current = false;
    };
  }, [todoKey, isWoreda]);

  const parentName = isWoreda ? (regions?.find((r) => r.code === region)?.name ?? region) : fixedWoredaName;
  const numberColumn = (key: string, header: string, value: (a: AreaRow) => number | null | undefined): Column<AreaRow> => ({
    key,
    header,
    align: "center",
    className: "px-2 sm:px-3 text-center whitespace-nowrap",
    cell: (a) => <span className="text-[13.5px] text-slate-700">{countText(value(a))}</span>,
  });
  const columns: Column<AreaRow>[] = [
    {
      key: "area",
      header: unit,
      className: "whitespace-nowrap px-2.5 sm:px-4",
      cell: (a) => (
        <span className="leading-tight">
          <span className="block text-[14px] font-semibold text-ink">{a.name}</span>
          <span className="block text-[12px] text-muted">{a.sub}</span>
        </span>
      ),
    },
    numberColumn("farmers", "Farmers", (a) => counts[a.code]?.farmers),
    ...(isWoreda ? [numberColumn("kebeles", "Kebeles", (a) => counts[a.code]?.kebeles)] : []),
    numberColumn("agents", "Agents", (a) => counts[a.code]?.agents),
    numberColumn("grievances", "Grievances", (a) => grievancesOf(a.code)),
    ...(extra ? extraColumns(extra, statusFilter, coverageFilter, (next) => { setStatusFilter(next); setPage(1); }, (next) => { setCoverageFilter(next); setPage(1); }) : []),
  ];

  return (
    <Card className="overflow-hidden p-0 shadow-card">
      <div className="flex flex-col gap-3 px-3.5 py-3 sm:px-5 sm:py-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="whitespace-nowrap text-[15px] sm:text-[17px] font-semibold text-ink">{unit} comparison</h2>
          <span className="text-[12.5px] text-muted">Sort by</span>
          {(["grievances", "name"] as const).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={sort === key}
              onClick={() => {
                setSort(key);
                setPage(1);
              }}
              className={cn(
                "h-8 rounded-md border px-3 text-[12.5px] font-medium transition-colors",
                sort === key ? "border-brand-green bg-brand-wash text-brand-green" : "border-line bg-white text-ink-soft hover:text-ink",
              )}
            >
              {key === "grievances" ? "Grievances" : "Name"}
            </button>
          ))}
        </div>
        <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center lg:w-auto">
          {isWoreda && !fixedRegion && (
            <Dropdown
              value={region}
              onChange={(code) => {
                setRegion(code);
                setPage(1);
              }}
              options={(regions ?? []).map((r) => ({ value: r.code, label: r.name }))}
              placeholder={regions ? "Select region" : "Loading regions…"}
              className="sm:w-[220px] [&>button]:h-10"
              renderValue={(o) => <span className="text-[13px] text-ink">Region: {o.label}</span>}
            />
          )}
          <SearchInput
            value={query}
            onChange={(value) => {
              setQuery(value);
              setPage(1);
            }}
            placeholder={isWoreda ? "Search Woreda or Zone…" : "Search Kebele…"}
            className="min-w-0 sm:w-[240px]"
          />
        </div>
      </div>

      <DataTable
        itemLabel={`${unit.toLowerCase()}s`}
        columns={columns}
        rows={loading || noParent ? [] : pageRows}
        rowKey={(a) => a.code}
        minWidth={isWoreda ? "min-w-[720px] xl:min-w-full" : extra ? "min-w-[1080px] xl:min-w-full" : "min-w-[600px] xl:min-w-full"}
        paginate={false}
        state={regionsError || areas?.error ? "error" : loading ? "loading" : "ready"}
        onRetry={() => window.location.reload()}
        emptyTitle={noParent ? (isWoreda ? "Choose a Region" : "No Woreda on your account yet") : query.trim() ? `No ${unit} matches the search` : `No ${unit}s found in ${parentName}`}
        emptyHint={query.trim() ? "Try a different name." : undefined}
      />
      {!loading && !areas?.error && filtered.length > 0 && (
        <TablePagination
          page={page}
          pageSize={pageSize}
          total={filtered.length}
          itemLabel={`${unit.toLowerCase()}s`}
          onPageChange={setPage}
          onPageSizeChange={(size: number) => {
            setPageSize(size);
            setPage(1);
          }}
        />
      )}
    </Card>
  );
}
