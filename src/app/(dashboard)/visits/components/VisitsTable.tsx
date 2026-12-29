"use client";

import { useEffect, useState } from "react";
import { useAuthStore } from "@/store/useAuthStore";
import { Card } from "@/components/ui/Card";
import { tabClass } from "@/components/ui/PageTabs";
import { AdvancedFiltersButton } from "@/components/ui/AdvancedFiltersButton";
import { SearchInput } from "@/components/ui/SearchInput";
import { DatePicker } from "@/components/ui/DatePicker";
import { EmptyState } from "@/components/ui/EmptyState";
import { RowAction } from "@/components/ui/RowAction";
import { matchesQuery, searchPlaceholder } from "@/lib/search";
import { AdvancedFiltersDrawer, type FilterSelection } from "@/components/ui/AdvancedFiltersDrawer";
import { FilterDropdown, type FilterOption } from "@/components/ui/FilterDropdown";
import { TablePagination, usePagination } from "@/components/ui/TablePagination";
import { MENU_ICONS, RowMenu } from "@/components/ui/RowMenu";
import { PersonCell } from "@/components/ui/PersonCell";
import { VisitStatusPill } from "@/features/visits";
import { VisitDetailsModal } from "@/features/visits";
import { RescheduleVisitModal } from "@/features/visits";
import { CancelVisitModal, canActOnVisit, isOwnVisit, canCancel, canLogOutcome, canReschedule, canStartVisit, listLatestVisits, LogOutcomeModal, StartVisitModal, toVisitRecord, visitStatusLabel } from "@/features/visits";
import { Banner } from "@/components/ui/Banner";
import type { ApiVisit, VisitRecord } from "@/features/visits";
import { VisitsStats } from "./VisitsStats";
import type { FilterFieldConfig } from "@/components/ui/AdvancedFiltersDrawer";
import { areaFilterOptions, useOwnArea } from "@/features/geo";
import { hasVisitRange, NO_VISIT_RANGE, visitRangeLabel, visitRangeQuery, type VisitRange } from "./visitRange";

const SEARCH_PLACEHOLDER = searchPlaceholder(["Date & time", "Agent", "Farmer", "Kebele", "Purpose", "Status"]);

interface VisitFilters extends FilterSelection {
  agent: Set<string>;
  kebele: Set<string>;
  status: Set<string>;
}

const EMPTY: VisitFilters = { agent: new Set(), kebele: new Set(), status: new Set() };

type ActiveModal = { type: "view" | "reschedule" | "start" | "outcome" | "cancel"; visit: VisitRecord } | null;

// physical_status values in the order the Status filter lists them; any other value follows.
const STATUS_ORDER = ["Planned", "Confirmed", "In progress", "Physical Visit Complete", "Missed", "Rescheduled", "Cancelled", "Superseded"];


/** Filter options with counts from the loaded rows; `order` fixes the list (status), otherwise first-seen order. */
const optionsOf = (values: string[], order?: string[]): FilterOption[] =>
  (order ?? [...new Set(values)]).map((value) => ({ value, label: value, count: values.filter((v) => v === value).length }));

const isoToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

// With no day picked the table asks for everything the caller may see, up to the API maximum.
const ALL_DATES_LIMIT = 500;

export function VisitsTable() {
  // GET /visits is scoped by the backend: a DA gets every visit in their Kebeles, officers those in their scope. The
  // table shows all of them, a DA's included; the Visit Planner calendar is the one narrowed to the DA's own visits.
  const isDA = useAuthStore((s) => s.role === "DA");
  const ownDaId = useAuthStore((s) => s.profile?.daId ?? null);
  const ownUser = useAuthStore((s) => s.user?.id ?? null);
  const ownEmail = useAuthStore((s) => s.user?.email ?? null);
  const me = { user: ownUser, daId: ownDaId };
  // A visit is the DA's own when its user is one of their login ids (without case).
  const isMine = (user: string | null | undefined) => !!user && isOwnVisit(user, [ownUser, ownEmail]);
  // "View planned": the Visit Planner calendar on the visit's day. For a DA only on another DA's visit, told apart by the
  // visit's user against the signed-in user (their own are on their calendar already); an officer has it on every row.
  const showViewPlanned = (v: VisitRecord) => !isDA || (!!v.ownerUser && !isMine(v.ownerUser));
  const [date, setDate] = useState(isoToday);
  const [selectedDate, setSelectedDate] = useState(isoToday);
  // Rows and the day they were loaded for; a mismatch means a newer day is loading.
  // Bumped after a reschedule: the new visit may be on another day, so the list is read again.
  const [reload, setReload] = useState(0);
  // The Advanced Filters' Date Range: asked of the API (from / to) in place of the single day while it is set.
  const [range, setRange] = useState<VisitRange>(NO_VISIT_RANGE);
  const inRange = hasVisitRange(range);
  const scopeKey = `${date}:${range.from}:${range.to}`;
  const key = `${scopeKey}:${reload}`;
  const [loaded, setLoaded] = useState<{ key: string; rows: VisitRecord[]; all: ApiVisit[]; total: number; capped: boolean; error: string | null } | null>(null);

  useEffect(() => {
    let current = true;
    // Newest scheduled first, and with no day picked the latest ALL_DATES_LIMIT visits (not the earliest).
    listLatestVisits(visitRangeQuery(range) ?? (date ? { date } : {}), ALL_DATES_LIMIT)
      .then(({ items, all, total, capped }) => current && setLoaded({ key, rows: items.map(toVisitRecord), all, total, capped, error: null }))
      .catch((err: unknown) => current && setLoaded({ key, rows: [], all: [], total: 0, capped: false, error: err instanceof Error ? err.message : "Could not load visits." }));
    return () => {
      current = false;
    };
  }, [date, range, key]);

  // Swap in the backend's copy of a visit after an action on it, and close the dialog.
  const replaceRow = (visit: Parameters<typeof toVisitRecord>[0]) => {
    const row = toVisitRecord(visit);
    setLoaded((prev) => (prev ? { ...prev, rows: prev.rows.map((r) => (r.id === row.id ? row : r)), all: prev.all.map((v) => (v.name === visit.name ? visit : v)) } : prev));
    setModal(null);
    return row;
  };

  // A reload keeps the rows on screen until the fresh list arrives.
  const loading = !loaded || (loaded.key !== key && !loaded.key.startsWith(`${scopeKey}:`));
  const source = loading ? [] : loaded.rows;
  const error = loading ? null : loaded.error;
  const agentOptions = optionsOf(source.map((v) => v.agent));
  const kebeleOptions = areaFilterOptions(source.map((v) => v.kebele));
  // A Kebele the user's own /me area fixes is no filter: the rows are limited to it.
  const own = useOwnArea();
  const kebeleIsFilter = own.isFilter("kebele");
  const statuses = source.map(visitStatusLabel);
  const statusOptions = optionsOf(statuses, [...STATUS_ORDER.filter((s) => statuses.includes(s)), ...new Set(statuses.filter((s) => !STATUS_ORDER.includes(s)))]);
  const filterFields: FilterFieldConfig[] = [
    ...(isDA ? [] : [{ key: "agent", label: "Agent", allLabel: "All agents", placeholder: "All Agent", options: agentOptions }]),
    // A DA works in their own Kebele only, so they get no Kebele filter (here or on the column).
    ...(kebeleIsFilter ? [{ key: "kebele", label: "Kebele", allLabel: "All kebeles", placeholder: "All Kebele", options: kebeleOptions }] : []),
    { key: "status", label: "Status", allLabel: "All Status", placeholder: "All", options: statusOptions },
  ];
  const [filters, setFilters] = useState<VisitFilters>(EMPTY);
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [modal, setModal] = useState<ActiveModal>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const activeFilterCount = Object.values(filters).filter((set) => set.size > 0).length + (inRange ? 1 : 0);

  const setFilter = (key: keyof VisitFilters) => (next: Set<string>) =>
    setFilters((prev) => ({ ...prev, [key]: next }));

  const rows = source.filter(
    (v) =>
      (filters.agent.size === 0 || filters.agent.has(v.agent)) &&
      (filters.kebele.size === 0 || filters.kebele.has(v.kebele)) &&
      (filters.status.size === 0 || filters.status.has(visitStatusLabel(v))) &&
      matchesQuery(query, v),
  );

  const { pageRows, paginationProps } = usePagination(rows);

  const tilesScope = inRange ? visitRangeLabel(range) : !date ? "all dates" : date === isoToday() ? "today" : new Date(`${date}T00:00:00`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });

  return (
    <>
    {/* The tiles count the table's visits (the picked day, or all dates); for an officer they add up to its total. */}
    {/* A DA's tiles count their own visits (the table lists every visit of their Kebele); a visit with no user counts too. */}
    <VisitsStats visits={loading ? [] : loaded.error ? null : isDA ? loaded.all.filter((v) => isOwnVisit(v.user, [ownUser, ownEmail])) : loaded.all} loading={loading} capped={!loading && loaded.capped} scope={tilesScope} />
    <Card className="overflow-hidden p-0 shadow-card">
      {notice && <Banner tone="success" onDismiss={() => setNotice(null)} className="m-4 mb-0">{notice}</Banner>}

      {/* Top Filter Tabs (Today / All dates) styled identically to PageTabs */}
      <div role="tablist" aria-label="Visit date filters" className="flex w-full items-center border-b border-line bg-white overflow-x-auto no-scrollbar">
        <button
          type="button"
          role="tab"
          aria-selected={!inRange && date === isoToday()}
          onClick={() => {
            setDate(isoToday());
            setSelectedDate(isoToday());
            setRange(NO_VISIT_RANGE);
          }}
          className={tabClass(!inRange && date === isoToday())}
        >
          Today
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={!inRange && date === ""}
          onClick={() => {
            setDate("");
            setRange(NO_VISIT_RANGE);
          }}
          className={tabClass(!inRange && date === "")}
        >
          All dates
        </button>
      </div>

      {/* Toolbar */}
      <div className="flex flex-col gap-2.5 sm:gap-3 p-3.5 sm:p-4 lg:flex-row lg:items-center lg:justify-between border-b border-line-soft">
        <div className="flex w-full items-center justify-between gap-2.5 sm:w-auto sm:justify-start sm:gap-3">
          <div className="flex items-center gap-2 shrink-0">
            <h2 className="text-[14px] sm:text-[15px] font-semibold text-ink">Visits</h2>
            {loaded && !loaded.error && (
              <span className="text-[12px] sm:text-[13px] text-muted">{loaded.total.toLocaleString()} total</span>
            )}
          </div>

          {/* Modern Animated Calendar Popover */}
          <DatePicker
            value={date}
            fallbackDate={selectedDate || isoToday()}
            onChange={(newDate) => {
              setDate(newDate);
              if (newDate) setSelectedDate(newDate);
              // A single day replaces the date range.
              setRange(NO_VISIT_RANGE);
            }}
            // As wide as the date it shows, not the whole toolbar row (the picker is full width by default, for forms).
            className="h-9 sm:h-10 w-auto min-w-[145px] sm:min-w-[160px]"
          />
          {/* The Date Range in force, with a way out of it. */}
          {inRange && (
            <span id="visits-date-range" className="inline-flex h-9 sm:h-10 items-center gap-1.5 whitespace-nowrap rounded-lg border border-brand-border bg-brand-mint pl-3 pr-1.5 text-[12.5px] sm:text-[13px] font-semibold text-brand-green">
              {visitRangeLabel(range)}
              <button type="button" onClick={() => setRange(NO_VISIT_RANGE)} aria-label="Clear the date range" title="Clear the date range" className="flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-brand-tint">
                <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </span>
          )}
        </div>

        <div className="flex w-full items-center gap-2 sm:gap-2.5 lg:w-auto lg:justify-end">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={SEARCH_PLACEHOLDER}
            className="flex-1 min-w-0 sm:w-auto lg:w-[260px] xl:w-[280px] lg:flex-initial [&_input]:w-full"
          />

          <AdvancedFiltersButton
            activeCount={activeFilterCount}
            onClick={() => setIsFiltersOpen(true)}
            className="shrink-0 h-9 sm:h-10"
          />
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto green-scrollbar">
        <table className="w-full min-w-[880px] border-collapse text-left">
          <thead>
            <tr className="border-y border-line bg-surface text-[13.5px] sm:text-[14px] font-semibold text-slate-500">
              <th className="whitespace-nowrap px-4 py-3 font-semibold">Date &amp; time</th>
              {/* A DA's own visits: no Agent column (it is always them); who assigned them lives on the Assignments page. */}
              {!isDA && (
                <th className="whitespace-nowrap px-4 py-3 font-semibold">
                  <FilterDropdown label="Agent" allLabel="All agents" options={agentOptions} selected={filters.agent} onApply={setFilter("agent")} />
                </th>
              )}
              <th className="whitespace-nowrap px-4 py-3 font-semibold">Farmer</th>
              <th className="whitespace-nowrap px-4 py-3 font-semibold">
                {kebeleIsFilter ? <FilterDropdown label="Kebele" allLabel="All kebeles" options={kebeleOptions} selected={filters.kebele} onApply={setFilter("kebele")} /> : "Kebele"}
              </th>
              <th className="whitespace-nowrap px-4 py-3 font-semibold">Visit type</th>
              <th className="whitespace-nowrap px-4 py-3 font-semibold">Purpose</th>
              <th className="whitespace-nowrap px-4 py-3 text-center font-semibold">
                <FilterDropdown label="Status" allLabel="All Status" options={statusOptions} selected={filters.status} onApply={setFilter("status")} />
              </th>
              <th className="whitespace-nowrap px-4 py-3 text-right font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody className="text-[14px] text-slate-700">
            {loading && (
              <tr>
                <td colSpan={isDA ? 7 : 8} className="px-4 py-8 text-center text-[13.5px] text-muted">Loading visits…</td>
              </tr>
            )}
            {error && (
              <tr>
                <td colSpan={isDA ? 7 : 8} className="px-4 py-6"><EmptyState tone="error" title="Could not load visits" hint={error} /></td>
              </tr>
            )}
            {!loading && !error && rows.length === 0 && (
              <tr>
                <td colSpan={isDA ? 7 : 8} className="px-4 py-6">
                  {source.length === 0 ? (
                    <EmptyState title={inRange ? "No visits in this date range" : date ? "No visits on this day" : "No visits yet"} hint={inRange ? "Change the date range, or clear it." : date ? "Pick another date, or plan a visit." : "Planned visits will show up here."} />
                  ) : (
                    <EmptyState title="No visits match the selected filters" hint="Clear a filter or try a different search." />
                  )}
                </td>
              </tr>
            )}
            {pageRows.map((v) => {
              const showLogOutcome = canLogOutcome(v);
              // Start is for a signed-in Development Agent only, on a Planned / Confirmed visit (no DA-ID check).
              const showStart = isDA && canStartVisit(v);
              const canResched = v.physicalStatus === undefined || canReschedule(v);
              const canCanc = canCancel(v) && canActOnVisit(v, isDA, me);
              const viewPlanned = showViewPlanned(v);
              const hasMoreActions = canResched || canCanc || viewPlanned;

              return (
                <tr key={v.id} className="border-b border-line-soft transition-colors last:border-0 hover:bg-surface">
                  <td className="whitespace-nowrap px-4 py-3.5 leading-tight">
                    <span className="font-medium text-ink">{v.date}</span>
                    <br />
                    <span className="text-[13px] text-slate-500">- {v.time}</span>
                  </td>
                  {!isDA && <td className="whitespace-nowrap px-4 py-3.5 text-slate-700">{v.agent}</td>}
                  <td className="px-4 py-3.5">
                    <PersonCell truncate name={v.farmerName} avatar={v.farmerAvatar} subtitle={v.farmerId} className="max-w-[190px] sm:max-w-[240px]" />
                  </td>
                  <td className="whitespace-nowrap px-4 py-3.5 text-slate-700">{v.kebele}</td>
                  <td className="whitespace-nowrap px-4 py-3.5 text-slate-700">{v.visitType ?? "—"}</td>
                  <td className="px-4 py-3.5 max-w-[220px] sm:max-w-[280px]">
                    <p className="line-clamp-2 text-[13.5px] leading-snug text-slate-700" title={v.purpose}>
                      {v.purpose}
                    </p>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3.5 text-center">
                    <VisitStatusPill status={visitStatusLabel(v)} />
                  </td>
                  <td className="whitespace-nowrap px-4 py-3.5 text-right">
                    <div className="flex items-center justify-end gap-1.5 sm:gap-2">
                      {showLogOutcome && (
                        <RowAction tone="solid" icon="edit" onClick={() => setModal({ type: "outcome", visit: v })}>
                          Log outcome
                        </RowAction>
                      )}
                      {showStart && (
                        <RowAction tone="solid" icon="check" onClick={() => setModal({ type: "start", visit: v })}>
                          Start
                        </RowAction>
                      )}
                      <RowAction onClick={() => setModal({ type: "view", visit: v })} icon="view">
                        View
                      </RowAction>
                      {hasMoreActions && (
                        <RowMenu
                          label={`More actions for visit with ${v.farmerName}`}
                          items={[
                            viewPlanned && { label: "View planned", icon: MENU_ICONS.calendar, href: `/visits/${encodeURIComponent(v.id)}` },
                            viewPlanned && (canResched || canCanc) && { divider: true },
                            canResched && { label: "Reschedule visit", icon: MENU_ICONS.calendar, onSelect: () => setModal({ type: "reschedule", visit: v }) },
                            canResched && canCanc && { divider: true },
                            canCanc && { label: "Cancel visit", icon: MENU_ICONS.cancel, tone: "danger", onSelect: () => setModal({ type: "cancel", visit: v }) },
                          ]}
                        />
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <TablePagination {...paginationProps} itemLabel="visits" />

      <AdvancedFiltersDrawer
        isOpen={isFiltersOpen}
        onClose={() => setIsFiltersOpen(false)}
        fields={filterFields}
        filters={filters}
        range={range}
        onApply={(next, dates) => {
          setFilters({
            agent: next.agent ?? new Set(),
            kebele: next.kebele ?? new Set(),
            status: next.status ?? new Set(),
          });
          // The Date Range is read from the API (from / to); the day picked on the toolbar no longer applies then.
          setRange(dates);
          if (hasVisitRange(dates)) setDate("");
        }}
      />

      {modal?.type === "view" && (
        <VisitDetailsModal
          visit={modal.visit}
          onClose={() => setModal(null)}
          onReschedule={(visit) => setModal({ type: "reschedule", visit })}
          canReschedule={modal.visit.physicalStatus === undefined || canReschedule(modal.visit)}
        />
      )}
      {modal?.type === "reschedule" && (
        <RescheduleVisitModal
          visit={modal.visit}
          onClose={() => setModal(null)}
          onRescheduled={(moved) => {
            const row = toVisitRecord(moved);
            setModal(null);
            setReload((r) => r + 1);
            setNotice(`Visit moved to ${row.date}, ${row.time} as ${row.id}. The old visit is kept as Superseded.`);
          }}
        />
      )}
      {modal?.type === "cancel" && (
        <CancelVisitModal
          visit={modal.visit}
          onClose={() => setModal(null)}
          onCancelled={(cancelled) => {
            const row = replaceRow(cancelled);
            setNotice(`Visit ${row.id} with ${row.farmerName} is cancelled.`);
          }}
        />
      )}
      {modal?.type === "start" && (
        <StartVisitModal
          visit={modal.visit}
          onClose={() => setModal(null)}
          onStarted={(started) => {
            const row = replaceRow(started);
            setNotice(`Checked in for ${row.farmerName} (${row.id}). The visit is now in progress; log the outcome when you are done.`);
          }}
        />
      )}
      {modal?.type === "outcome" && (
        <LogOutcomeModal
          visit={modal.visit}
          onClose={() => setModal(null)}
          onSubmitted={(closed) => {
            const row = replaceRow(closed);
            setNotice(`Outcome submitted for ${row.farmerName} (${row.id}). The visit is complete.`);
          }}
        />
      )}
    </Card>
    </>
  );
}
