"use client";

import { useMemo, useState } from "react";
import { AdvancedFiltersDrawer, type FilterFieldConfig, type FilterSelection } from "@/components/ui/AdvancedFiltersDrawer";
import { Banner } from "@/components/ui/Banner";
import { useScopeAreas } from "@/features/geo";
import { formatLabel } from "@/lib/export";
import {
  formatDayMonth,
  formatIsoDate,
  formatWeekLabel,
  getCurrentWeekStartIso,
  getRecentMonthsList,
  getTodayAttendanceForDate,
  getTodayDate,
  getTodayIso,
  getTodayLabel,
  getWeeklyAttendance,
  getWeeklyStats,
  parseIsoDate,
  type AttendanceTab,
  type CustomRangeState,
} from "./attendanceData";
import { AREA_FILTER_KEYS, AttendanceSourceProvider, NO_AREA_FILTERS, useTeamAttendance, type AreaFilterKey, type AreaFilters } from "./attendanceSource";
import { AttendanceHeader } from "./AttendanceHeader";
import { AttendanceControls } from "./AttendanceControls";
import { AgentAttendanceSummaryCard } from "./AgentAttendanceSummaryCard";
import { TodayStatsCards } from "./TodayStatsCards";
import { TodayAttendanceTable } from "./TodayAttendanceTable";
import { WeeklyAttendanceTable } from "./WeeklyAttendanceTable";
import { SingleAgentWeeklyView } from "./SingleAgentWeeklyView";
import { MonthlyAttendanceGrid } from "./MonthlyAttendanceGrid";
import { MonthlyAgentCalendar } from "./MonthlyAgentCalendar";
import { CustomDateAttendance } from "./CustomDateAttendance";
import { ExportAttendanceModal } from "./ExportAttendanceModal";

interface TeamAttendanceWorkspaceProps {
  /** ?agent=: a DA-ID (from the Agents list) or part of a name; opens on that DA. */
  initialAgent?: string;
  initialTab?: AttendanceTab;
}

const AREA_LABELS: Record<AreaFilterKey, [string, string]> = {
  region: ["Region", "All regions"],
  zone: ["Zone", "All zones"],
  woreda: ["Woreda", "All woredas"],
  kebele: ["Kebele", "All kebeles"],
};

const plusDays = (iso: string, days: number) => {
  const d = parseIsoDate(iso);
  d.setDate(d.getDate() + days);
  return formatIsoDate(d);
};

export function TeamAttendanceWorkspace({
  initialAgent,
  initialTab = "week",
}: TeamAttendanceWorkspaceProps) {
  const [tab, setTab] = useState<AttendanceTab>(initialTab);
  const [notice, setNotice] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);

  const todayIso = getTodayIso();
  const todayDate = getTodayDate();
  const defaultWeekStartIso = getCurrentWeekStartIso();
  const recentMonths = getRecentMonthsList(4);
  const currentMonthEntry = recentMonths[recentMonths.length - 1];

  // Custom date range state (shared between Controls and CustomDateAttendance)
  const [customRange, setCustomRange] = useState<CustomRangeState>(() => {
    const startIso = "2026-11-09";
    const endIso = todayIso;
    const sDate = new Date(2026, 10, 9);
    let totalDays = 0;
    let workingDays = 0;
    const cur = new Date(sDate);
    while (cur <= todayDate) {
      totalDays++;
      if (cur.getDay() !== 0 && cur.getDay() !== 6) workingDays++;
      cur.setDate(cur.getDate() + 1);
    }
    return {
      start: startIso,
      end: endIso,
      totalDays: totalDays || 10,
      workingDays: workingDays || 8,
      label: `09 Nov – ${formatDayMonth(endIso)} ${todayDate.getFullYear()}`,
    };
  });

  // Date states for Today, Week, Month
  const [currentDateLabel, setCurrentDateLabel] = useState(() => getTodayLabel());
  const [currentDateIso, setCurrentDateIso] = useState(() => todayIso);

  const [selectedWeekLabel, setSelectedWeekLabel] = useState(() => formatWeekLabel(defaultWeekStartIso));
  const [selectedWeekStartIso, setSelectedWeekStartIso] = useState(() => defaultWeekStartIso);

  const [selectedMonthLabel, setSelectedMonthLabel] = useState(() => currentMonthEntry.label);
  const [selectedMonthIndex, setSelectedMonthIndex] = useState(() => currentMonthEntry.monthIndex);
  const [selectedMonthYear, setSelectedMonthYear] = useState(() => currentMonthEntry.year);

  // The dates on screen, read from GET /attendance-punches for every DA of the team.
  const [from, to] = useMemo(() => {
    if (tab === "today") return [currentDateIso, currentDateIso];
    if (tab === "week") return [selectedWeekStartIso, plusDays(selectedWeekStartIso, 6)];
    if (tab === "month") {
      const first = formatIsoDate(new Date(selectedMonthYear, selectedMonthIndex, 1));
      return [first, formatIsoDate(new Date(selectedMonthYear, selectedMonthIndex + 1, 0))];
    }
    return [customRange.start, customRange.end];
  }, [tab, currentDateIso, selectedWeekStartIso, selectedMonthIndex, selectedMonthYear, customRange.start, customRange.end]);
  // Region / Zone / Woreda / Kebele: narrow the team to DAs posted there, and are sent to GET /attendance-punches.
  const [areaFilters, setAreaFilters] = useState<AreaFilters>(NO_AREA_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const { source, team, teamSize, loading, error, failed } = useTeamAttendance(from, to, areaFilters);
  const agents = source.agents;
  const activeFilterCount = AREA_FILTER_KEYS.filter((k) => areaFilters[k].size > 0).length;

  // The options: the user's own areas from the geo Master Data (get_master_data), not the team's values.
  const geo: Record<AreaFilterKey, ReturnType<typeof useScopeAreas>> = {
    region: useScopeAreas("region"),
    zone: useScopeAreas("zone"),
    woreda: useScopeAreas("woreda"),
    kebele: useScopeAreas("kebele"),
  };
  // The Master Data's areas first, then the team's own postings it does not list (an Admin has no Master Data list
  // below Region); each with how many of the team's DAs are posted there.
  const areaFields: FilterFieldConfig[] = AREA_FILTER_KEYS.map((k) => {
    const names = new Map((geo[k] ?? []).map((a) => [a.code, a.name] as const));
    for (const a of team) {
      const code = a.areas?.[k];
      if (code && !names.has(code)) names.set(code, a.areaNames?.[k] || code);
    }
    return {
      key: k,
      label: AREA_LABELS[k][0],
      allLabel: AREA_LABELS[k][1],
      placeholder: "All",
      options: [...names].map(([code, name]) => ({ value: code, label: name, count: team.filter((a) => a.areas?.[k] === code).length })),
    };
  });

  // Counts for the Today tab on the picked day, across the team.
  const todayStats = useMemo(() => {
    const recs = getTodayAttendanceForDate(source, currentDateIso, todayIso);
    const checkedIn = recs.filter((r) => r.status === "Checked In").length;
    return { checkedIn, notCheckedIn: recs.length - checkedIn };
  }, [source, currentDateIso, todayIso]);

  // The DA from ?agent= (DA-ID or name), else the whole team, until the user picks.
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const defaultAgentIds = useMemo(() => {
    const q = initialAgent?.trim().toLowerCase();
    const found = q ? agents.find((a) => a.id.toLowerCase() === q || a.name.toLowerCase().includes(q)) : undefined;
    return new Set(found ? [found.id] : agents.map((a) => a.id));
  }, [agents, initialAgent]);
  const selectedAgentIds = picked ?? defaultAgentIds;

  const isSingleAgent = selectedAgentIds.size === 1;
  const singleAgentId = isSingleAgent ? [...selectedAgentIds][0] : undefined;
  const currentAgent = useMemo(() => agents.find((a) => a.id === singleAgentId), [agents, singleAgentId]);

  const singleAgentWeekStats = useMemo(() => {
    if (!currentAgent) return undefined;
    return getWeeklyStats(getWeeklyAttendance({ ...source, agents: [currentAgent] }, selectedWeekStartIso, todayIso));
  }, [source, currentAgent, selectedWeekStartIso, todayIso]);

  const subtitle = currentAgent
    ? `${currentAgent.name} · ${currentAgent.role} · ${currentAgent.kebele} kebele`
    : activeFilterCount > 0
      ? `${agents.length} of ${teamSize} agents in the picked areas`
      : `All agents · ${agents.length} in your team`;

  return (
    <AttendanceSourceProvider source={source}>
      <div className="flex w-full flex-col gap-4 animate-fade-in">
        {/* Notice Banner */}
        {notice && (
          <Banner tone="success" onDismiss={() => setNotice(null)}>
            {notice}
          </Banner>
        )}
        {error && (
          <Banner tone="error" title="Could not load your team">
            {error}
          </Banner>
        )}
        {!error && failed > 0 && (
          <Banner tone="warning">
            Attendance of {failed} agent{failed === 1 ? "" : "s"} could not be read; they show as not checked in.
          </Banner>
        )}

        {/* Header */}
        <AttendanceHeader
          onExport={() => setExportOpen(true)}
          onFilters={() => setFiltersOpen(true)}
          activeFilterCount={activeFilterCount}
          subtitle={loading && agents.length === 0 ? "Loading your team…" : subtitle}
        />

        {/* Controls Bar: Tabs, Date Navigation, Multi-Agent Selector */}
        <AttendanceControls
          activeTab={tab}
          onTabChange={setTab}
          selectedAgentIds={selectedAgentIds}
          onAgentSelectionChange={setPicked}
          checkedInCount={todayStats.checkedIn}
          notCheckedInCount={todayStats.notCheckedIn}
          customRange={customRange}
          onCustomRangeChange={setCustomRange}
          onDateChange={(label, iso) => {
            setCurrentDateLabel(label);
            setCurrentDateIso(iso);
          }}
          onWeekChange={(label, startIso) => {
            setSelectedWeekLabel(label);
            setSelectedWeekStartIso(startIso);
          }}
          onMonthChange={(label, mIdx, yr) => {
            setSelectedMonthLabel(label);
            setSelectedMonthIndex(mIdx);
            setSelectedMonthYear(yr);
          }}
        />

        {loading && <p className="px-1 text-[13px] text-muted">Loading attendance…</p>}
        {!loading && !error && agents.length === 0 && (
          <p className="px-1 text-[13px] text-muted">{activeFilterCount > 0 ? "No agents in the picked areas." : "No agents in your team."}</p>
        )}

        {/* Main Content by Tab */}
        {tab === "today" && (
          <div className="flex flex-col gap-4">
            <TodayStatsCards
              checkedInCount={todayStats.checkedIn}
              notCheckedInCount={todayStats.notCheckedIn}
              totalAgents={agents.length}
            />
            <TodayAttendanceTable
              selectedAgentIds={selectedAgentIds}
              selectedDate={currentDateLabel}
              selectedDateIso={currentDateIso}
            />
          </div>
        )}

        {tab === "week" && (
          <>
            {isSingleAgent && currentAgent ? (
              <div className="flex flex-col gap-4 animate-fade-in">
                <AgentAttendanceSummaryCard
                  agent={currentAgent}
                  checkedIn={singleAgentWeekStats?.checkedIn}
                  notCheckedIn={singleAgentWeekStats?.notCheckedIn}
                  hoursSoFar={singleAgentWeekStats?.hoursSoFar}
                />
                <SingleAgentWeeklyView
                  agent={currentAgent}
                  selectedWeekStartIso={selectedWeekStartIso}
                />
              </div>
            ) : (
              <WeeklyAttendanceTable
                selectedAgentIds={selectedAgentIds}
                selectedWeekLabel={selectedWeekLabel}
                selectedWeekStartIso={selectedWeekStartIso}
              />
            )}
          </>
        )}

        {tab === "month" && (
          <>
            {isSingleAgent && singleAgentId ? (
              <MonthlyAgentCalendar
                agentId={singleAgentId}
                selectedMonthLabel={selectedMonthLabel}
                monthIndex={selectedMonthIndex}
                year={selectedMonthYear}
              />
            ) : (
              <MonthlyAttendanceGrid
                selectedAgentIds={selectedAgentIds}
                onSelectAgent={(agentId) => setPicked(new Set([agentId]))}
                selectedMonthLabel={selectedMonthLabel}
                selectedMonthIndex={selectedMonthIndex}
                selectedMonthYear={selectedMonthYear}
              />
            )}
          </>
        )}

        {tab === "custom" && (
          <CustomDateAttendance
            selectedAgentIds={selectedAgentIds}
            customRange={customRange}
          />
        )}

        <AdvancedFiltersDrawer
          isOpen={filtersOpen}
          onClose={() => setFiltersOpen(false)}
          fields={areaFields}
          filters={areaFilters as unknown as FilterSelection}
          showDateRange={false}
          onApply={(next) => {
            setAreaFilters(Object.fromEntries(AREA_FILTER_KEYS.map((k) => [k, next[k] ?? new Set<string>()])) as AreaFilters);
            // The picked agents may be outside the new areas: start again from everyone left.
            setPicked(null);
          }}
        />

        {/* Export: the attendance on screen, as a file (mounted when open, so it starts from the current selection) */}
        {exportOpen && (
          <ExportAttendanceModal
            isOpen
            onClose={() => setExportOpen(false)}
            from={from}
            to={to}
            rangeLabel={
              tab === "today"
                ? currentDateLabel
                : tab === "week"
                ? selectedWeekLabel
                : tab === "month"
                ? selectedMonthLabel
                : customRange.label
            }
            loading={loading}
            initialSelectedAgentIds={selectedAgentIds}
            onExport={(format, rows) => {
              setNotice(`Exported ${rows} attendance row${rows === 1 ? "" : "s"} (${formatLabel(format)}).`);
            }}
          />
        )}
      </div>
    </AttendanceSourceProvider>
  );
}
