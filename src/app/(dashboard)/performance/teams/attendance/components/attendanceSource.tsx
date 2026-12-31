"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useAreaNames } from "@/features/geo";
import { listAttendanceDays, listWholeTeam, loadAgentCodeLists, nameAgentCodes, type AgentCodeLists, type ApiAgent, type ApiAttendanceDay } from "@/features/agents";
import { EMPTY_SOURCE, type AttendanceAgent, type AttendanceSource } from "./attendanceData";

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase() || "DA";

/**
 * A my-team DA as the attendance page shows it; the DA-ID is its id. The specialisation comes as its
 * DA_SPECIALISATION code and is named from `lists` (the code is shown when the list does not hold it).
 */
const NO_CODE_LISTS: AgentCodeLists = { educationLevel: [], specialisation: [] };

export function toAttendanceAgent(api: ApiAgent, lists: AgentCodeLists = NO_CODE_LISTS): AttendanceAgent {
  const a = nameAgentCodes(api, lists);
  const name = a.full_name?.trim() || a.da_id;
  return {
    id: a.da_id,
    user: a.user ?? null,
    name,
    role: a.specialisation ? `DA – ${a.specialisation}` : "Development Agent",
    kebele: a.kebele_name || a.kebele || "—",
    initials: initialsOf(name),
    phone: a.phone ?? "",
    areas: { region: a.region ?? null, zone: a.zone ?? null, woreda: a.woreda ?? null, kebele: a.kebele ?? null },
    areaNames: { region: a.region_name ?? null, zone: a.zone_name ?? null, woreda: a.woreda_name ?? null, kebele: a.kebele_name ?? null },
  };
}

/** The API gave this DA's Kebele no name: `kebele_name` is empty, or repeats the code. */
const unnamedKebele = (a: AttendanceAgent) => !a.areaNames?.kebele || a.areaNames.kebele === a.areas?.kebele;

/**
 * The DAs with their Kebele by name. A row the API did not name carries the code: `names` (code → name, from the geo
 * lookup) gives its name, "Data Not Found" for a code the geo Master Data does not hold. A row the API named, or a
 * code not read yet, stays as it is.
 */
export function withKebeleNames(agents: AttendanceAgent[], names: Record<string, string>): AttendanceAgent[] {
  return agents.map((a) => {
    const code = a.areas?.kebele;
    const name = code && unnamedKebele(a) ? names[code] : undefined;
    return name ? { ...a, kebele: name } : a;
  });
}

// ---- Area filters (Region, Zone, Woreda, Kebele) ----

export const AREA_FILTER_KEYS = ["region", "zone", "woreda", "kebele"] as const;
export type AreaFilterKey = (typeof AREA_FILTER_KEYS)[number];
/** Area codes picked per level (geo Master Data codes, e.g. kebele "ET04100612"); an empty set = all. */
export type AreaFilters = Record<AreaFilterKey, Set<string>>;
export const NO_AREA_FILTERS: AreaFilters = { region: new Set(), zone: new Set(), woreda: new Set(), kebele: new Set() };

/** Whether a DA's posting is in every picked area. */
export const inAreas = (agent: AttendanceAgent, filters: AreaFilters) =>
  AREA_FILTER_KEYS.every((k) => filters[k].size === 0 || filters[k].has(agent.areas?.[k] ?? ""));

/** The area filters the API takes: one code per level, so a level is sent only when one area of it is picked. */
export function apiAreaFilters(filters: AreaFilters): Partial<Record<AreaFilterKey, string>> {
  return Object.fromEntries(AREA_FILTER_KEYS.filter((k) => filters[k].size === 1).map((k) => [k, [...filters[k]][0]]));
}

type TeamState = { agents: AttendanceAgent[]; error: string | null } | null;

/**
 * The Development Agents (POST /da-services/da-agents, with today's punches); null while loading. Read page by page:
 * one call returns at most 500, and a wide scope (an Admin's) may hold more.
 */
function useTeam(): TeamState {
  const [team, setTeam] = useState<TeamState>(null);
  useEffect(() => {
    let live = true;
    // The specialisation code list never fails the page: an unread list shows the codes.
    Promise.all([listWholeTeam(), loadAgentCodeLists()]).then(
      ([agents, lists]) => live && setTeam({ agents: agents.map((a) => toAttendanceAgent(a, lists)), error: null }),
      (err: unknown) => live && setTeam({ agents: [], error: err instanceof Error ? err.message : "Could not load your team." }),
    );
    return () => {
      live = false;
    };
  }, []);
  return team;
}

type DaysState = { key: string; days: Map<string, ApiAttendanceDay>; failed: number };

/**
 * Each DA's days with a punch from `from` to `to` (GET /attendance-punches, one call per DA with a portal user: the
 * API takes one user), with the DA-ID and the picked areas as filters. Days without a row had no punch.
 */
function useDays(agents: AttendanceAgent[], from: string, to: string, areas: Partial<Record<AreaFilterKey, string>>) {
  const areaKey = JSON.stringify(areas);
  const key = `${from}|${to}|${areaKey}|${agents.map((a) => a.id).join(",")}`;
  const [state, setState] = useState<DaysState | null>(null);
  useEffect(() => {
    if (agents.length === 0) return;
    let live = true;
    let failed = 0;
    const geo = JSON.parse(areaKey) as Partial<Record<AreaFilterKey, string>>;
    void Promise.all(
      agents
        .filter((a) => a.user)
        .map((a) =>
          listAttendanceDays({ user: a.user!, fromDate: from, toDate: to, daId: a.id, ...geo }).then(
            (rows) => rows.map((r) => [`${a.id}|${r.punched_date}`, r] as const),
            () => {
              failed++;
              return [];
            },
          ),
        ),
    ).then((lists) => live && setState({ key, days: new Map(lists.flat()), failed }));
    return () => {
      live = false;
    };
  }, [agents, from, to, areaKey, key]);
  const current = state?.key === key ? state : null;
  return { days: current?.days ?? null, failed: current?.failed ?? 0 };
}

/** The DA that `query` names (a DA-ID, or part of a name), else every DA: the page's selection until the user picks. */
export function defaultSelection(agents: AttendanceAgent[], query?: string): Set<string> {
  const q = query?.trim().toLowerCase();
  const found = q ? agents.find((a) => a.id.toLowerCase() === q || a.name.toLowerCase().includes(q)) : undefined;
  return new Set(found ? [found.id] : agents.map((a) => a.id));
}

/** Which DAs the page is showing, so only their attendance is read. */
export interface AttendanceSelection {
  /** The DAs the user picked; null until they pick. */
  picked: Set<string> | null;
  /** ?agent=: the DA the page opens on. */
  initialAgent?: string;
  /** Read every DA whatever the selection (the export can take any of them). */
  everyone?: boolean;
}

export interface TeamAttendance {
  source: AttendanceSource;
  /** The DAs on screen: the user's pick, else the one ?agent= names, else all. */
  selectedAgentIds: Set<string>;
  /** The whole team, before the area filters (for counts and the filters' options). */
  teamSize: number;
  team: AttendanceAgent[];
  /** The team or its days are still loading. */
  loading: boolean;
  error: string | null;
  /** DAs whose attendance could not be read for this range. */
  failed: number;
}

/**
 * The team (narrowed to the picked areas) and the attendance of the DAs on screen for the dates on screen: one DA
 * selected reads one DA's punches, "Select all agents" reads everyone's.
 */
export function useTeamAttendance(from: string, to: string, filters: AreaFilters = NO_AREA_FILTERS, selection: AttendanceSelection = EVERYONE): TeamAttendance {
  const loaded = useTeam();
  // Kebeles the API did not name, each with its Woreda: the lookup reads a Woreda's Kebeles when it is passed with them.
  const codes = useMemo(
    () => (loaded?.agents ?? []).flatMap((a) => (unnamedKebele(a) ? [a.areas?.woreda, a.areas?.kebele] : [])),
    [loaded],
  );
  const names = useAreaNames(codes);
  const team = useMemo(() => loaded && { ...loaded, agents: withKebeleNames(loaded.agents, names) }, [loaded, names]);
  const agents = useMemo(() => (team?.agents ?? []).filter((a) => inAreas(a, filters)), [team, filters]);
  const areas = useMemo(() => apiAreaFilters(filters), [filters]);
  const { picked, initialAgent, everyone } = selection;
  const selectedAgentIds = useMemo(() => picked ?? defaultSelection(agents, initialAgent), [picked, agents, initialAgent]);
  const shown = useMemo(() => (everyone ? agents : agents.filter((a) => selectedAgentIds.has(a.id))), [everyone, agents, selectedAgentIds]);
  const { days, failed } = useDays(shown, from, to, areas);
  const source = useMemo<AttendanceSource>(
    () => ({ agents, day: (agentId, iso) => days?.get(`${agentId}|${iso}`) }),
    [agents, days],
  );
  return {
    source,
    selectedAgentIds,
    teamSize: team?.agents.length ?? 0,
    team: team?.agents ?? NO_AGENTS,
    loading: !team || (shown.length > 0 && !days),
    error: team?.error ?? null,
    failed,
  };
}

const NO_AGENTS: AttendanceAgent[] = [];
const EVERYONE: AttendanceSelection = { picked: null, everyone: true };

const AttendanceSourceContext = createContext<AttendanceSource>(EMPTY_SOURCE);

export function AttendanceSourceProvider({ source, children }: { source: AttendanceSource; children: ReactNode }) {
  return <AttendanceSourceContext.Provider value={source}>{children}</AttendanceSourceContext.Provider>;
}

/** The team and its loaded days, for the page's tables and pickers. */
export const useAttendanceSource = () => useContext(AttendanceSourceContext);
