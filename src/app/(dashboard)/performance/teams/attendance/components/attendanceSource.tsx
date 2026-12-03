"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { listAttendanceDays, listMyTeam, type ApiAgent, type ApiAttendanceDay } from "@/features/agents";
import { EMPTY_SOURCE, type AttendanceAgent, type AttendanceSource } from "./attendanceData";

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase() || "DA";

/** A my-team DA as the attendance page shows it; the DA-ID is its id. */
export function toAttendanceAgent(a: ApiAgent): AttendanceAgent {
  const name = a.full_name?.trim() || a.da_id;
  return {
    id: a.da_id,
    user: a.user ?? null,
    name,
    role: a.specialisation ? `DA – ${a.specialisation}` : "Development Agent",
    kebele: a.kebele_name || a.kebele || "—",
    initials: initialsOf(name),
    phone: a.phone ?? "",
  };
}

type TeamState = { agents: AttendanceAgent[]; error: string | null } | null;

/** The signed-in user's team (GET /agents/my-team, the whole team in one call); null while loading. */
function useTeam(): TeamState {
  const [team, setTeam] = useState<TeamState>(null);
  useEffect(() => {
    let live = true;
    listMyTeam({ limit: 500 }).then(
      (t) => live && setTeam({ agents: t.agents.map(toAttendanceAgent), error: null }),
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
 * Each DA's days with a punch from `from` to `to` (GET /attendance-punches?user=&from_date=&to_date=, one call per DA
 * with a portal user). Days without a row had no punch.
 */
function useDays(agents: AttendanceAgent[], from: string, to: string) {
  const key = `${from}|${to}|${agents.map((a) => a.id).join(",")}`;
  const [state, setState] = useState<DaysState | null>(null);
  useEffect(() => {
    if (agents.length === 0) return;
    let live = true;
    let failed = 0;
    Promise.all(
      agents
        .filter((a) => a.user)
        .map((a) =>
          listAttendanceDays(a.user!, from, to).then(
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
  }, [agents, from, to, key]);
  const current = state?.key === key ? state : null;
  return { days: current?.days ?? null, failed: current?.failed ?? 0 };
}

export interface TeamAttendance {
  source: AttendanceSource;
  /** The team or its days are still loading. */
  loading: boolean;
  error: string | null;
  /** DAs whose attendance could not be read for this range. */
  failed: number;
}

/** The team and its attendance for the dates on screen. */
export function useTeamAttendance(from: string, to: string): TeamAttendance {
  const team = useTeam();
  const agents = useMemo(() => team?.agents ?? [], [team]);
  const { days, failed } = useDays(agents, from, to);
  const source = useMemo<AttendanceSource>(
    () => ({ agents, day: (agentId, iso) => days?.get(`${agentId}|${iso}`) }),
    [agents, days],
  );
  return {
    source,
    loading: !team || (agents.length > 0 && !days),
    error: team?.error ?? null,
    failed,
  };
}

const AttendanceSourceContext = createContext<AttendanceSource>(EMPTY_SOURCE);

export function AttendanceSourceProvider({ source, children }: { source: AttendanceSource; children: ReactNode }) {
  return <AttendanceSourceContext.Provider value={source}>{children}</AttendanceSourceContext.Provider>;
}

/** The team and its loaded days, for the page's tables and pickers. */
export const useAttendanceSource = () => useContext(AttendanceSourceContext);
