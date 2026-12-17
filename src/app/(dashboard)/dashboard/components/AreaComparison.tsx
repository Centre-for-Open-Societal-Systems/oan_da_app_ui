"use client";

import { useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/Card";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Dropdown } from "@/components/ui/Dropdown";
import { FilterDropdown, type FilterOption } from "@/components/ui/FilterDropdown";
import { Pill } from "@/components/ui/Pill";
import { SearchInput } from "@/components/ui/SearchInput";
import { PAGE_SIZES, TablePagination } from "@/components/ui/TablePagination";
import { STATUS_TONE, listGeographyBreakdown, type GeographyQuery, type GeographyRow, type KebeleStatus } from "@/features/dashboard";
import { listKbGeo, type KbGeo } from "@/features/communication";
import { useAreaNames, areaName } from "@/features/geo";
import { cn } from "@/lib/utils";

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

/** The geography breakdown of one table, by area code. `rows` is null when the read failed. */
interface GeoCounts {
  key: string;
  rows: Record<string, GeographyRow> | null;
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
 * Supervisor. The areas and their names come from the geo Master Data. Farmers, Agents and (for a Woreda) Kebeles
 * come from one call of GET /dashboard/geography-breakdown per table, for the role's own areas. Grievances are counted
 * from the grievance list, so the table can be sorted by them. Searchable by name, sorted by Grievances or Name, paged.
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
  const [areas, setAreas] = useState<{ parent: string; rows: AreaRow[]; error: string | null } | null>(null);
  const [geo, setGeo] = useState<GeoCounts | null>(null);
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

  // Farmers, Agents, Kebeles and Grievances per area: one geography breakdown for this table. Woreda rows for the Zone (or the
  // Region, when no Zone is picked yet); Kebele rows for the Woreda.
  const geoKey = `${rowsAreWoredas}|${region}|${zone}|${parent}`;
  useEffect(() => {
    if (!parent || (rowsAreWoredas && !region && !zone)) return;
    let current = true;
    const query: GeographyQuery = rowsAreWoredas ? { level: "woreda", ...(zone ? { zone } : { region }) } : { level: "kebele", woreda: parent };
    listGeographyBreakdown(query).then(
      ({ rows }) => current && setGeo({ key: geoKey, rows: Object.fromEntries(rows.map((r) => [r.code, r])) }),
      () => current && setGeo({ key: geoKey, rows: null }),
    );
    return () => {
      current = false;
    };
  }, [geoKey, parent, rowsAreWoredas, region, zone]);
  const geoReady = geo && geo.key === geoKey ? geo : null;
  /** One area's count from the breakdown: undefined while it is read, null when the read failed, 0 for an area it does not list. */
  const countOf = (code: string, pick: (r: GeographyRow) => number | null): number | null | undefined => {
    if (!geoReady) return undefined;
    if (geoReady.rows === null) return null;
    const row = geoReady.rows[code];
    return row ? pick(row) : 0;
  };

  const noParent = !parent;
  const loading = !regionsError && !noParent && (!areas || areas.parent !== parent || !geoReady);

  const filtered = useMemo(() => {
    const read = areas && areas.parent === parent ? areas.rows : [];
    // A Kebele the dashboard summary or coverage lists but the Master Data does not is listed as well.
    const known = new Set(read.map((a) => a.code));
    const onlyExtra = Object.entries(extra ?? {})
      .filter(([code]) => !known.has(code))
      .map(([code, e]) => ({ code, name: e.name || areaName(code), sub: `${fixedWoredaName} Woreda` }));
    const all = onlyExtra.length ? [...read, ...onlyExtra].sort((a, b) => a.name.localeCompare(b.name)) : read;
    const q = query.trim().toLowerCase();
    const rows = all.filter(
      (a) =>
        (!q || a.name.toLowerCase().includes(q) || a.sub.toLowerCase().includes(q)) &&
        (statusFilter.size === 0 || (!!extra?.[a.code]?.status && statusFilter.has(extra[a.code].status!))),
    );
    if (sort === "name") return rows;
    const g: Record<string, number> = {};
    for (const [code, row] of Object.entries(geoReady?.rows ?? {})) g[code] = row.grievances;
    return [...rows].sort((a, b) => (g[b.code] ?? 0) - (g[a.code] ?? 0) || a.name.localeCompare(b.name));
  }, [areas, parent, query, sort, geoReady, extra, fixedWoredaName, statusFilter]);

  const pageRows = filtered.slice((page - 1) * pageSize, page * pageSize);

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
    numberColumn("farmers", "Farmers", (a) => countOf(a.code, (r) => r.farmers)),
    ...(rowsAreWoredas ? [numberColumn("kebeles", "Kebeles", (a) => countOf(a.code, (r) => r.kebeles ?? 0))] : []),
    numberColumn("agents", "Agents", (a) => countOf(a.code, (r) => r.agents)),
    numberColumn("grievances", "Grievances", (a) => countOf(a.code, (r) => r.grievances)),
    ...(extra ? [statusColumn(extra, statusFilter, (next) => { setStatusFilter(next); setPage(1); })] : []),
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
