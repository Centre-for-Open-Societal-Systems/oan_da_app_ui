"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Card } from "@/components/ui/Card";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Dropdown } from "@/components/ui/Dropdown";
import { FilterDropdown, type FilterOption } from "@/components/ui/FilterDropdown";
import { Pill } from "@/components/ui/Pill";
import { SearchInput } from "@/components/ui/SearchInput";
import { PAGE_SIZES, TablePagination } from "@/components/ui/TablePagination";
import { listWholeTeam } from "@/features/agents";
import { STATUS_TONE, type KebeleStatus } from "@/features/dashboard";
import { listKbGeo, type KbGeo } from "@/features/communication";
import { useAreaNames } from "@/features/geo";
import { countKebeleFarmers, listFarmers } from "@/features/farmers";
import { GRIEVANCE_PAGE_MAX, listGrievances, type ApiGrievance } from "@/features/grievances";
import { mapWithLimit } from "@/lib/async";
import { sharedRead } from "@/lib/sharedRead";
import { cn } from "@/lib/utils";

/** Counts read at once for the areas on the page. */
const COUNT_CONCURRENCY = 4;
/** Grievance pages read at most for the per-area count (GRIEVANCE_PAGE_MAX each). */
const GRIEVANCE_PAGES_MAX = 20;

/**
 * The Grievances column and the "Sort by" buttons are hidden for now: with this off the grievance list is not read
 * either, and the rows stay in name order. Set it to true to bring the count and the sorting back.
 */
const SHOW_GRIEVANCES = false;

type SortKey = "grievances" | "name";

const STATUSES: KebeleStatus[] = ["On track", "Watch", "At risk"];

/** What the Supervisor's dashboard knows of a Kebele besides the counts: its status (GET /dashboard/summary), by code. */
export interface KebeleExtra {
  name: string;
  status: KebeleStatus | null;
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
  kebeles?: number | null;
}

const settled = async (read: Promise<number | null>): Promise<number | null> => read.catch(() => null);

// An area's farmer count is kept for a few minutes: a revisit of the page (or a remount) does not count it again.
const AREA_COUNT_MS = 5 * 60_000;

/** Farmers and Kebeles of one Woreda: GET /farmers by woreda_code, the geo Master Data. Agents come from one read (see below). */
async function countWoreda(code: string): Promise<AreaCounts> {
  const [farmers, kebeles] = await Promise.all([
    settled(sharedRead(`area-farmers:woreda:${code}`, AREA_COUNT_MS, () => listFarmers({ pageSize: 1, filterBy: { woreda_code: { in: [code] } } }).then((p) => p.total))),
    settled(listKbGeo("kebele", code).then((rows) => rows.length)),
  ]);
  return { farmers, kebeles };
}

/** Farmers of one Kebele: GET /farmers by kebele_code (as My Farmers counts them). Agents come from one read (see below). */
async function countKebele(code: string): Promise<AreaCounts> {
  return { farmers: await settled(sharedRead(`area-farmers:kebele:${code}`, AREA_COUNT_MS, () => countKebeleFarmers(code))) };
}

/**
 * The DAs of every area under `parent` (a Region's Woredas, or a Woreda's Kebeles), counted per area from one list read
 * of the DA Hierarchy (POST /da-services/da-agents, filtered by the parent, paged). Null while loading or when it failed.
 */
function useAgentCountsUnder(parent: string, rowsAreWoredas: boolean, region: string): Record<string, number> | null {
  const [counts, setCounts] = useState<{ parent: string; counts: Record<string, number> } | null>(null);
  useEffect(() => {
    // A Zone's Woredas are counted from the DAs of that Zone (the DA list filters by Region and Zone); a Woreda's Kebeles
    // from the DAs of that Woreda.
    if (!parent || (rowsAreWoredas && !region)) return;
    let current = true;
    const key = rowsAreWoredas ? `region:${region}:zone:${parent}` : `woreda:${parent}`;
    sharedRead(`area-agents:${key}`, AREA_COUNT_MS, () => listWholeTeam({ filters: rowsAreWoredas ? { region: [region], zone: [parent] } : { woreda: [parent] } }))
      .then((agents) => {
        if (!current) return;
        const byArea: Record<string, number> = {};
        for (const a of agents) {
          const area = rowsAreWoredas ? a.woreda : a.kebele;
          if (area) byArea[area] = (byArea[area] ?? 0) + 1;
        }
        setCounts({ parent, counts: byArea });
      })
      .catch(() => current && setCounts({ parent, counts: {} }));
    return () => {
      current = false;
    };
  }, [parent, rowsAreWoredas, region]);
  return counts && counts.parent === parent ? counts.counts : null;
}

/** Grievances per area code (`codeOf` picks the Woreda or the Kebele), from the grievance list, newest first. */
// The grievance list is read once for both counts (Woreda and Kebele) and kept for a minute, so a remount of the
// dashboard does not read it again.
const readAllGrievances = (): Promise<ApiGrievance[]> =>
  sharedRead("dashboard-grievances", 60_000, async () => {
    const all: ApiGrievance[] = [];
    for (let page = 1; page <= GRIEVANCE_PAGES_MAX; page++) {
      const { items, total } = await listGrievances({ page, pageSize: GRIEVANCE_PAGE_MAX });
      all.push(...items);
      if (items.length < GRIEVANCE_PAGE_MAX || page * GRIEVANCE_PAGE_MAX >= total) break;
    }
    return all;
  });

/** Grievances per area code (`codeOf` picks the Woreda or the Kebele), from the grievance list, newest first. */
async function countGrievances(codeOf: (g: ApiGrievance) => string | null | undefined): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const g of await readAllGrievances()) {
    const code = codeOf(g);
    if (code) counts[code] = (counts[code] ?? 0) + 1;
  }
  return counts;
}


/** The Supervisor's extra column: each Kebele's Status, filterable. */
function statusColumn(extra: Record<string, KebeleExtra>, statusFilter: Set<string>, onStatus: (next: Set<string>) => void): Column<AreaRow> {
  const all = Object.values(extra);
  const statusOptions: FilterOption[] = STATUSES.map((st) => ({ value: st, label: st, count: all.filter((e) => e.status === st).length }));
  return {
    key: "status",
    header: <FilterDropdown label="Status" allLabel="All statuses" options={statusOptions} selected={statusFilter} onApply={onStatus} />,
    align: "center",
    className: "px-2 sm:px-3 text-center whitespace-nowrap",
    cell: (a) => {
      const st = extra[a.code]?.status;
      return st ? <Pill tone={STATUS_TONE[st]}>{st}</Pill> : <span className="text-[13px] text-subtle">—</span>;
    },
  };
}

const countText = (value: number | null | undefined) => (value === undefined ? "…" : value === null ? "—" : value.toLocaleString());

type AreaComparisonProps =
  /**
   * A Region's Woredas side by side, with their Farmers, Kebeles, Agents and Grievances. The Admin picks the Region;
   * an Executive's own `region` is fixed (no picker).
   */
  | { level: "woreda"; region?: string; zone?: string }
  /**
   * Supervisor: the Kebeles of their own Woreda side by side, with their Farmers, Agents and Grievances, and from
   * `extra` their Status (a Kebele only `extra` knows of is listed too).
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
  const extra = props.level === "kebele" ? props.extra : undefined;
  const fixedRegion = props.level === "woreda" ? (props.region ?? "") : "";
  const fixedZone = props.level === "woreda" ? (props.zone ?? "") : "";
  const [statusFilter, setStatusFilter] = useState<Set<string>>(new Set());

  const [regions, setRegions] = useState<KbGeo[] | null>(null);
  const [regionsError, setRegionsError] = useState<string | null>(null);
  const [pickedRegion, setRegion] = useState("");
  const region = fixedRegion || pickedRegion;
  // The Zone (Admin picks it under the Region; an Executive's own is fixed). Its Woredas are the rows.
  const [zones, setZones] = useState<KbGeo[] | null>(null);
  const [pickedZone, setZone] = useState("");
  const zone = fixedZone || pickedZone;
  const [woredaChoices, setWoredaChoices] = useState<KbGeo[]>([]);
  // A Woreda picked under the Zone: its Kebeles replace the Woredas in the table.
  const [pickedWoreda, setWoreda] = useState("");
  const drilled = isWoreda && pickedWoreda !== "";
  const rowsAreWoredas = isWoreda && !drilled;
  const unit = rowsAreWoredas ? "Woreda" : "Kebele";
  // Names of the Zone and the picked Woreda: from their lists when loaded, else from the geo names (an Executive's Zone is fixed, so no list).
  const geoNames = useAreaNames([zone, pickedWoreda]);
  const zoneName = zones?.find((z) => z.code === zone)?.name ?? geoNames[zone] ?? zone;
  const woredaName = woredaChoices.find((w) => w.code === pickedWoreda)?.name ?? geoNames[pickedWoreda] ?? pickedWoreda;
  /** The Woreda the Kebeles of this table lie in: the Supervisor's own, or the picked one. */
  const woredaLabel = isWoreda ? woredaName : fixedWoredaName;
  /** The parent the rows were read for: the Zone (its Woredas), or a Woreda (its Kebeles). */
  const parent = isWoreda ? (drilled ? pickedWoreda : zone) : fixedWoreda;
  const agentCounts = useAgentCountsUnder(parent, rowsAreWoredas, region);
  const [areas, setAreas] = useState<{ parent: string; rows: AreaRow[]; error: string | null } | null>(null);
  const [counts, setCounts] = useState<Record<string, AreaCounts>>({});
  const [grievances, setGrievances] = useState<Record<string, number> | null | "error">(null);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("name");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0]);

  // Admin: the Regions, once; the first one is picked.
  useEffect(() => {
    if (!isWoreda || fixedRegion || fixedZone) return;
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
  }, [isWoreda, fixedRegion, fixedZone]);

  // The Zones of the picked Region (Admin): the first one is picked. A new Region starts with its first Zone and no Woreda.
  useEffect(() => {
    if (!isWoreda || fixedZone || !region) return;
    let current = true;
    listKbGeo("zone", region).then(
      (rows) => {
        if (!current) return;
        setZones(rows);
        setZone((z) => (rows.some((r) => r.code === z) ? z : rows[0]?.code ?? ""));
        setWoreda("");
      },
      () => current && setZones([]),
    );
    return () => {
      current = false;
    };
  }, [isWoreda, fixedZone, region]);

  // The Woredas of the Zone: the picker's choices, and the Woreda names.
  useEffect(() => {
    if (!isWoreda || !zone) return;
    let current = true;
    listKbGeo("woreda", zone).then(
      (rows) => current && setWoredaChoices(rows),
      () => current && setWoredaChoices([]),
    );
    return () => {
      current = false;
    };
  }, [isWoreda, zone]);

  // The rows: the Zone's Woredas, or the Woreda's Kebeles (a Supervisor's table, or a Woreda picked under the Zone).
  useEffect(() => {
    if (!parent) return;
    let current = true;
    const read = rowsAreWoredas
      ? listKbGeo("woreda", parent).then((rows) => rows.map((w) => ({ code: w.code, name: w.name, sub: `${zoneName} Zone` })).sort((a, b) => a.name.localeCompare(b.name)))
      : listKbGeo("kebele", parent).then((rows) => rows.map((k) => ({ code: k.code, name: k.name, sub: `${woredaLabel} Woreda` })));
    read.then(
      (rows) => current && setAreas({ parent, rows, error: null }),
      (err: unknown) => current && setAreas({ parent, rows: [], error: err instanceof Error ? err.message : `Could not load the ${unit}s.` }),
    );
    return () => {
      current = false;
    };
  }, [parent, rowsAreWoredas, woredaLabel, zoneName, unit]);

  // Grievances per area, once (not read while the column is hidden).
  useEffect(() => {
    if (!SHOW_GRIEVANCES) return;
    let current = true;
    countGrievances((g) => (rowsAreWoredas ? g.woreda_code : g.kebele_code)).then(
      (byArea) => current && setGrievances(byArea),
      () => current && setGrievances("error"),
    );
    return () => {
      current = false;
    };
  }, [rowsAreWoredas]);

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
        (statusFilter.size === 0 || (!!extra?.[a.code]?.status && statusFilter.has(extra[a.code].status!))),
    );
    if (sort === "name") return rows;
    const g = grievances && grievances !== "error" ? grievances : {};
    return [...rows].sort((a, b) => (g[b.code] ?? 0) - (g[a.code] ?? 0) || a.name.localeCompare(b.name));
  }, [areas, parent, query, sort, grievances, extra, fixedWoredaName, statusFilter]);

  const pageRows = filtered.slice((page - 1) * pageSize, page * pageSize);

  // Counts for the areas on this page, each read once for the life of the table. The codes asked for are remembered
  // here, not cancelled when the page changes: a cancelled read used to be asked again on every page change.
  const todoKey = pageRows.map((a) => a.code).filter((code) => !counts[code]).join("|");
  const asked = useRef(new Set<string>());
  useEffect(() => {
    const todo = todoKey ? todoKey.split("|").filter((code) => !asked.current.has(code)) : [];
    if (todo.length === 0) return;
    todo.forEach((code) => asked.current.add(code));
    const count = rowsAreWoredas ? countWoreda : countKebele;
    mapWithLimit(todo, COUNT_CONCURRENCY, async (code) => [code, await count(code)] as const).then((pairs) =>
      setCounts((prev) => ({ ...prev, ...Object.fromEntries(pairs) })),
    );
  }, [todoKey, rowsAreWoredas]);

  const parentName = isWoreda ? (drilled ? woredaName : zoneName) : fixedWoredaName;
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
    ...(rowsAreWoredas ? [numberColumn("kebeles", "Kebeles", (a) => counts[a.code]?.kebeles)] : []),
    numberColumn("agents", "Agents", (a) => (agentCounts ? (agentCounts[a.code] ?? 0) : undefined)),
    ...(SHOW_GRIEVANCES ? [numberColumn("grievances", "Grievances", (a) => grievancesOf(a.code))] : []),
    ...(extra ? [statusColumn(extra, statusFilter, (next) => { setStatusFilter(next); setPage(1); })] : []),
  ];

  return (
    <Card className="overflow-hidden p-0 shadow-card">
      <div className="flex flex-col gap-3 px-3.5 py-3 sm:px-5 sm:py-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="whitespace-nowrap text-[15px] sm:text-[17px] font-semibold text-ink">{unit} comparison</h2>
          {SHOW_GRIEVANCES && <span className="text-[12.5px] text-muted">Sort by</span>}
          {SHOW_GRIEVANCES && (["grievances", "name"] as const).map((key) => (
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
          {isWoreda && !fixedRegion && !fixedZone && (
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
          {isWoreda && !fixedZone && zones && (
            <Dropdown
              value={zone}
              onChange={(code) => {
                setZone(code);
                setWoreda("");
                setPage(1);
              }}
              options={zones.map((z) => ({ value: z.code, label: z.name }))}
              placeholder="Select zone"
              className="sm:w-[220px] [&>button]:h-10"
              renderValue={(o) => <span className="text-[13px] text-ink">Zone: {o.label}</span>}
            />
          )}
          {isWoreda && zone && (
            <Dropdown
              value={pickedWoreda}
              onChange={(code) => {
                setWoreda(code);
                setPage(1);
              }}
              options={[{ value: "", label: "All woredas" }, ...woredaChoices.map((w) => ({ value: w.code, label: w.name }))]}
              placeholder="All woredas"
              className="sm:w-[220px] [&>button]:h-10"
              renderValue={(o) => <span className="text-[13px] text-ink">Woreda: {o.label}</span>}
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
        minWidth={rowsAreWoredas ? "min-w-[720px] xl:min-w-full" : extra ? "min-w-[720px] xl:min-w-full" : "min-w-[600px] xl:min-w-full"}
        paginate={false}
        showCount={false}
        state={regionsError || areas?.error ? "error" : loading ? "loading" : "ready"}
        onRetry={() => window.location.reload()}
        emptyTitle={noParent ? (isWoreda ? "Choose a Zone" : "No Woreda on your account yet") : query.trim() ? `No ${unit} matches the search` : `No ${unit}s found in ${parentName}`}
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
