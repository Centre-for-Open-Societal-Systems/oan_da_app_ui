"use client";

import { useMemo, useState } from "react";
import { AdvancedFiltersButton } from "@/components/ui/AdvancedFiltersButton";
import { AdvancedFiltersDrawer, type FilterFieldConfig, type FilterSelection } from "@/components/ui/AdvancedFiltersDrawer";
import { Banner } from "@/components/ui/Banner";
import { Card } from "@/components/ui/Card";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Pill } from "@/components/ui/Pill";
import { SearchInput } from "@/components/ui/SearchInput";
import type { KbGeo } from "@/features/communication";
import {
  AREA_LABELS,
  AREA_LEVELS,
  countAreaFilters,
  emptyAreaFilter,
  toAreaFilter,
  useAreaNames,
  useScopeAreas,
  type AreaFilterSelection,
  type AreaLevel,
} from "@/features/geo";
import {
  areaParents,
  chainTo,
  codesUnder,
  pruneAreas,
  selfIn,
  supervisorInAreas,
  supervisorMatchesQuery,
  supervisorRows,
  supervisorTotals,
  teamOfKebele,
  teamsModeFor,
  woredasFor,
  type SupervisorRow,
  type Team,
  type Viewer,
} from "@/features/hierarchy";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/store/useAuthStore";
import { useOrgTree } from "./useOrgTree";

/** Names from the login that place the user in the sample tree of Supervisors and teams (no API call). */
function useViewer(): Viewer {
  const user = useAuthStore((s) => s.user);
  const loc = useAuthStore((s) => s.profile?.location);
  return { name: user?.name, region: loc?.region?.name, woreda: loc?.woreda?.name, kebele: loc?.kebele?.name };
}

interface StatProps {
  label: string;
  value: React.ReactNode;
  subtitle?: string;
  accentBarColor: string;
  iconBox: string;
  icon: React.ReactNode;
}

function Stat({ label, value, subtitle, accentBarColor, iconBox, icon }: StatProps) {
  return (
    <div
      className={cn(
        "group relative flex flex-col justify-between overflow-hidden rounded-2xl border border-line bg-white p-3.5 sm:p-5 cursor-default select-none",
        "shadow-card transition-all duration-300 ease-out",
        "hover:-translate-y-1 hover:shadow-lg hover:border-slate-300/90",
      )}
    >
      <div className={cn("absolute left-0 top-0 bottom-0 w-1.25 sm:w-1.5 transition-all duration-300 ease-out group-hover:w-2", accentBarColor)} />
      <div className="flex items-start justify-between gap-2.5 pl-1">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] sm:text-[12px] font-bold text-ink-soft truncate">{label}</p>
          <div className="mt-1 sm:mt-1.5 text-[22px] sm:text-[28px] font-bold leading-tight text-ink tracking-tight transition-transform duration-300 ease-out group-hover:translate-x-0.5">
            {value}
          </div>
          {subtitle && (
            <p className="mt-0.5 text-[11px] sm:text-[11.5px] text-muted truncate hidden sm:block">
              {subtitle}
            </p>
          )}
        </div>
        <span
          className={cn(
            "flex h-9 w-9 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-xl",
            "transition-all duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)]",
            "group-hover:-translate-y-1 group-hover:scale-[1.12] group-hover:shadow-sm",
            iconBox,
          )}
        >
          {icon}
        </span>
      </div>
    </div>
  );
}

function teamColumns(): Column<Team>[] {
  return [
    {
      key: "sno",
      header: "S.No.",
      align: "center",
      className: "w-16 min-w-[64px] whitespace-nowrap",
      cell: (_t, index) => <span className="text-[13px] font-medium text-muted">{index + 1}</span>,
    },
    {
      key: "team",
      header: "Team",
      className: "min-w-[150px]",
      cell: (t) => (
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200/60 text-[11.5px] font-bold shadow-2xs">
            {t.name.split(" ").map((w) => w[0]).join("")}
          </span>
          <span className="font-semibold text-ink text-[13.5px]">{t.name}</span>
        </div>
      ),
    },
    {
      key: "kebeles",
      header: "Kebeles",
      className: "min-w-[260px]",
      cell: (t) => (
        <div className="flex flex-wrap gap-1.5 py-1 max-w-[360px]">
          {t.kebeles.map((k) => (
            <span key={k} className="inline-flex items-center rounded-md bg-surface px-2 py-0.5 text-[11.5px] font-medium text-slate-700 border border-line-soft whitespace-nowrap shadow-3xs">
              {k}
            </span>
          ))}
        </div>
      ),
    },
    {
      key: "agents",
      header: "Agents",
      align: "center",
      className: "min-w-[90px]",
      cell: (t) => (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11.5px] font-semibold text-brand-green border border-brand-green/20">
          <svg className="h-3 w-3 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            <path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2" />
            <circle cx="9" cy="7" r="4" />
          </svg>
          <span>{t.agents}</span>
        </span>
      ),
    },
    {
      key: "lead",
      header: "Lead · Reports to",
      className: "min-w-[160px]",
      cell: (t) => (
        <div className="flex items-center gap-1.5">
          <span className="font-semibold text-ink text-[13px]">{t.lead}</span>
          <span className="text-[10.5px] text-slate-500 font-medium px-1.5 py-0.2 rounded bg-slate-100 border border-slate-200/50">Lead</span>
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      className: "min-w-[110px]",
      cell: (t) => (
        <Pill tone={t.status === "Active" ? "green" : "slate"} dot>
          {t.status}
        </Pill>
      ),
    },
  ];
}

const Location = ({ children }: { children: React.ReactNode }) => (
  <div className="inline-flex self-start items-center gap-2 rounded-xl border border-line-soft bg-white/95 px-3.5 py-2 text-[13px] sm:text-[13.5px] font-semibold text-ink shadow-2xs">
    <span className="flex h-5 w-5 items-center justify-center rounded-md bg-emerald-50 text-brand-green">
      <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
        <circle cx="12" cy="10" r="3" />
      </svg>
    </span>
    <span className="text-slate-500 font-medium">Scope:</span>
    <span>{children}</span>
  </div>
);

// Supervisors and teams, by role (see teamsModeFor):
//   DA → their own team and who they report to (still sample data: there is no Teams API yet);
//   everyone else → the Supervisors in their part of the DA Hierarchy (GET /agents/my-team/tree), filtered by area.
export function SupervisorsTeams() {
  const role = useAuthStore((s) => s.role);
  return teamsModeFor(role) === "own" ? <OwnTeam /> : <SupervisorsInScope />;
}

// ---- DA: own team (sample data) -------------------------------------------------------------------------------
function OwnTeam() {
  const role = useAuthStore((s) => s.role);
  const viewer = useViewer();
  const woreda = woredasFor(role, viewer)[0];

  if (!woreda) return <Card className="py-8 text-center text-[14px] text-muted rounded-2xl shadow-card">No woredas in your scope.</Card>;
  const path = `${woreda.region} › ${woreda.name} woreda`;
  const self = selfIn(role, viewer);
  const team = teamOfKebele(woreda.teams, self?.place ?? viewer.kebele);
  const supervisor = self ? chainTo(self.id).at(-2) : undefined;
  return (
    <div className="flex flex-col gap-4">
      <Location>
        {path}
        {self && <span className="text-ink-soft"> · {self.place} kebele</span>}
      </Location>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Stat
          label="My Team"
          value={team?.name ?? "—"}
          subtitle="assigned team"
          accentBarColor="bg-emerald-500"
          iconBox="bg-emerald-50 text-emerald-600"
          icon={
            <svg className="h-5 w-5 sm:h-6 sm:w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              <path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <path d="M23 21v-2a4 4 0 00-3-3.87" />
              <path d="M16 3.13a4 4 0 010 7.75" />
            </svg>
          }
        />
        <Stat
          label="Reports To"
          value={supervisor?.name ?? team?.lead ?? "—"}
          subtitle="direct supervisor"
          accentBarColor="bg-blue-500"
          iconBox="bg-blue-50 text-blue-600"
          icon={
            <svg className="h-5 w-5 sm:h-6 sm:w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              <path d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <polyline points="16 11 18 13 22 9" />
            </svg>
          }
        />
        <Stat
          label="Delegate"
          value={team?.delegate ?? "—"}
          subtitle="stand-in reviewer"
          accentBarColor="bg-purple-500"
          iconBox="bg-purple-50 text-purple-600"
          icon={
            <svg className="h-5 w-5 sm:h-6 sm:w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <polyline points="12 6 12 12 14 14" />
            </svg>
          }
        />
        <Stat
          label="Agents in Team"
          value={team?.agents ?? "—"}
          subtitle="peers in kebele"
          accentBarColor="bg-amber-500"
          iconBox="bg-amber-50 text-amber-600"
          icon={
            <svg className="h-5 w-5 sm:h-6 sm:w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2" />
              <circle cx="12" cy="7" r="4" />
            </svg>
          }
        />
      </div>
      <Card className="rounded-2xl border border-line bg-white shadow-card overflow-hidden p-0">
        <DataTable
          title={
            <div className="flex items-center gap-2.5">
              <h2 className="text-[16px] sm:text-[17px] font-bold text-ink">My team</h2>
              <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-[11.5px] font-medium text-slate-600 border border-slate-200">
                {team ? "1 active team" : "No team"}
              </span>
            </div>
          }
          columns={teamColumns()}
          rows={team ? [team] : []}
          rowKey={(t) => t.id}
          paginate={false}
          minWidth="860px"
          emptyTitle="You are not in a team yet"
          emptyHint="Your supervisor adds your kebele to a team."
        />
      </Card>
    </div>
  );
}

// ---- Supervisor / Admin / Executive / Comms: Supervisors in scope, filtered by area -------------------------------
const PLURAL: Record<AreaLevel, string> = { region: "regions", zone: "zones", woreda: "woredas", kebele: "kebeles" };
const MAX_AREA_CHIPS = 6;

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

function supervisorColumns(label: (code: string) => string): Column<SupervisorRow>[] {
  return [
    {
      key: "sno",
      header: "S.No.",
      align: "center",
      className: "w-16 min-w-[64px] whitespace-nowrap",
      cell: (_r, index) => <span className="text-[13px] font-medium text-muted">{index + 1}</span>,
    },
    {
      key: "supervisor",
      header: "Supervisor",
      className: "min-w-[220px]",
      cell: (r) => (
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200/60 text-[11.5px] font-bold shadow-2xs">
            {initials(r.name)}
          </span>
          <div className="min-w-0">
            <p className="truncate font-semibold text-ink text-[13.5px]">{r.name}</p>
            <p className="truncate text-[11.5px] text-muted">
              {r.title}
              {r.user && r.user !== r.name ? ` · ${r.user}` : ""}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: "location",
      header: "Location",
      className: "min-w-[200px]",
      cell: (r) => {
        const path = AREA_LEVELS.filter((l) => r.area[l]).map((l) => label(r.area[l]!));
        return path.length ? <span className="text-[13px] text-ink-soft">{path.join(" › ")}</span> : <span className="text-muted">—</span>;
      },
    },
    {
      key: "woredas",
      header: "Woreda",
      className: "min-w-[220px]",
      cell: (r) => {
        const woredas = r.covers.woreda;
        if (!woredas.length) return <span className="text-muted">—</span>;
        const more = woredas.length - MAX_AREA_CHIPS;
        return (
          <div className="flex flex-wrap gap-1.5 py-1 max-w-[360px]">
            {woredas.slice(0, MAX_AREA_CHIPS).map((w) => (
              <span key={w} className="inline-flex items-center rounded-md bg-surface px-2 py-0.5 text-[11.5px] font-medium text-slate-700 border border-line-soft whitespace-nowrap shadow-3xs">
                {label(w)}
              </span>
            ))}
            {more > 0 && <span className="inline-flex items-center px-1 text-[11.5px] font-medium text-muted">+{more} more</span>}
          </div>
        );
      },
    },
    {
      key: "agents",
      header: "Agents",
      align: "center",
      className: "min-w-[90px]",
      cell: (r) => (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11.5px] font-semibold text-brand-green border border-brand-green/20">
          <svg className="h-3 w-3 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            <path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2" />
            <circle cx="9" cy="7" r="4" />
          </svg>
          <span>{r.agents}</span>
        </span>
      ),
    },
    {
      key: "reportsTo",
      header: "Reports to",
      className: "min-w-[150px]",
      cell: (r) => (r.reportsTo ? <span className="font-medium text-ink text-[13px]">{r.reportsTo}</span> : <span className="text-muted">—</span>),
    },
  ];
}

function SupervisorsInScope() {
  const [state, retry] = useOrgTree();
  const tree = state.status === "ready" ? state.tree : null;
  const rows = useMemo(() => supervisorRows(tree), [tree]);
  const rowCodes = useMemo(() => [...new Set(rows.flatMap((r) => AREA_LEVELS.flatMap((l) => r.covers[l])))], [rows]);
  const names = useAreaNames(rowCodes);
  // The filter lists: the areas of the user's own area from the geo Master Data, plus any area a supervisor is in.
  const regions = useScopeAreas("region");
  const zones = useScopeAreas("zone");
  const woredas = useScopeAreas("woreda");
  const kebeles = useScopeAreas("kebele");
  const geo: Record<AreaLevel, KbGeo[]> = { region: regions ?? [], zone: zones ?? [], woreda: woredas ?? [], kebele: kebeles ?? [] };
  const geoNames: Record<string, string> = Object.fromEntries(AREA_LEVELS.flatMap((l) => geo[l].map((a) => [a.code, a.name])));
  const allNames = { ...geoNames, ...names };
  const label = (code: string) => allNames[code] ?? code;

  const parents = useMemo(() => areaParents(tree), [tree]);
  const [query, setQuery] = useState("");
  // Advanced Filters, as on the Agents page: any number of areas per level, Region down to Kebele. A level lists only
  // the areas under the ones chosen above it, and unticking an area drops the ones chosen under it.
  const [filters, setFilters] = useState<AreaFilterSelection>(emptyAreaFilter);
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);
  // What the open drawer holds, not yet applied; null while it is closed.
  const [draft, setDraft] = useState<AreaFilterSelection | null>(null);
  const shown = draft ?? filters;
  const prune = (selection: FilterSelection): AreaFilterSelection => pruneAreas(toAreaFilter(selection), parents);

  // Each level lists the areas under the ones chosen above it, with how many of the supervisors there cover each.
  const filterFields: FilterFieldConfig[] = AREA_LEVELS.map((level, i) => {
    const above: Partial<AreaFilterSelection> = Object.fromEntries(AREA_LEVELS.slice(0, i).map((l) => [l, shown[l]]));
    const inAbove = rows.filter((r) => supervisorInAreas(r, above));
    const codes = [...new Set([...geo[level].map((a) => a.code), ...rows.flatMap((r) => r.covers[level])])];
    const options = codesUnder(level, codes, above, parents)
      .map((code) => ({ value: code, label: label(code), count: inAbove.filter((r) => r.covers[level].includes(code)).length }))
      .sort((a, b) => a.label.localeCompare(b.label));
    const plural = PLURAL[level];
    return {
      key: level,
      label: AREA_LABELS[level],
      allLabel: `All ${plural}`,
      placeholder: `All ${plural[0]!.toUpperCase()}${plural.slice(1)}`,
      options,
      emptyText: `No ${plural}`,
    };
  });

  const filtered = rows.filter((r) => supervisorInAreas(r, filters) && supervisorMatchesQuery(r, query, allNames));
  const activeCount = countAreaFilters(filters);
  const narrowed = activeCount > 0 || query.trim() !== "";
  const loading = state.status === "loading";
  // The tiles count the DA Hierarchy's supervisors on screen (after search and filters) and their DAs.
  const totals = supervisorTotals(filtered);
  const all = supervisorTotals(rows);
  const tile = (n: number) => (loading ? "…" : n);

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        <Stat
          label="Supervisors"
          value={tile(totals.supervisors)}
          subtitle={narrowed ? `of ${all.supervisors} in the DA Hierarchy` : "in the DA Hierarchy"}
          accentBarColor="bg-emerald-500"
          iconBox="bg-emerald-50 text-emerald-600"
          icon={
            <svg className="h-5 w-5 sm:h-6 sm:w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <polyline points="16 11 18 13 22 9" />
            </svg>
          }
        />
        <Stat
          label="DAs"
          value={tile(totals.agents)}
          subtitle={narrowed ? `of ${all.agents} under supervisors` : "reporting to these supervisors"}
          accentBarColor="bg-amber-500"
          iconBox="bg-amber-50 text-amber-600"
          icon={
            <svg className="h-5 w-5 sm:h-6 sm:w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
              <path d="M16 3.13a4 4 0 0 1 0 7.75" />
            </svg>
          }
        />
      </div>

      <Card className="rounded-2xl border border-line bg-white shadow-card overflow-hidden p-0">
        {/* Toolbar */}
        <div className="flex flex-col gap-3 px-3.5 py-3 sm:px-5 sm:py-4 md:flex-row md:items-center md:justify-between">
          <div className="flex shrink-0 items-center gap-2.5">
            <h2 className="text-[16px] sm:text-[17px] font-bold text-ink">Supervisors</h2>
            {!loading && state.status !== "error" && (
              <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-[11.5px] font-medium text-slate-600 border border-slate-200">
                {filtered.length} {filtered.length === 1 ? "supervisor" : "supervisors"}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 sm:gap-3 w-full md:w-auto">
            <SearchInput value={query} onChange={setQuery} placeholder="Search name or area…" className="flex-1 min-w-0 md:w-[260px] lg:w-[280px]" />
            <AdvancedFiltersButton
              activeCount={activeCount}
              onClick={() => {
                setDraft(filters);
                setIsFiltersOpen(true);
              }}
              className="shrink-0 h-10 px-3 sm:px-4"
            />
          </div>
        </div>

        {state.status === "error" && (
          <Banner tone="error" title="Supervisors could not be loaded" className="mx-4 mb-3">
            {state.message}
          </Banner>
        )}

        <DataTable
          columns={supervisorColumns(label)}
          rows={filtered}
          rowKey={(r) => r.id}
          state={loading ? "loading" : state.status === "error" ? "error" : "ready"}
          onRetry={retry}
          itemLabel="supervisors"
          minWidth="min-w-[980px] xl:min-w-full"
          emptyTitle={narrowed ? "No supervisors match the search or filters" : "No supervisors in your scope"}
          emptyHint={narrowed ? "Clear a filter or try a different search." : "Supervisors appear here once they are added to the DA Hierarchy."}
        />

        <AdvancedFiltersDrawer
          isOpen={isFiltersOpen}
          onClose={() => {
            setIsFiltersOpen(false);
            setDraft(null);
          }}
          fields={filterFields}
          filters={filters}
          showDateRange={false}
          normalize={(next) => ({ ...next, ...prune(next) })}
          onDraftChange={(next) => setDraft(toAreaFilter(next))}
          onApply={(next) => setFilters(prune(next))}
        />
      </Card>
    </div>
  );
}