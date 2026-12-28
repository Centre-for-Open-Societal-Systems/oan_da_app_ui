import { useEffect, useMemo, useState } from "react";
import { listDaAgents, type ApiAgent } from "@/features/agents";
import { useGeoChildren } from "@/features/geo";
import { kebeleRowsFromTeam, teamWoredas, type TeamKebeleRow } from "./teamKebeles";

/** Rows per page of POST /da-services/da-agents (its maximum is 500). */
const PAGE = 500;

/**
 * Every Development Agent the caller sees (POST /da-services/da-agents, page by page) and the Woreda codes among them.
 * The list sends no team scope or Woreda list, so the Woredas are those of the agents read.
 */
async function fetchWholeTeam(): Promise<{ areas: string[]; agents: ApiAgent[] }> {
  const first = await listDaAgents({ limit: PAGE, start: 0 });
  const agents = [...first.agents];
  while (agents.length < first.total) {
    const next = await listDaAgents({ limit: PAGE, start: agents.length });
    if (next.agents.length === 0) break;
    agents.push(...next.agents);
  }
  const areas = [...new Set(agents.map((a) => a.woreda).filter((w): w is string => !!w))];
  return { areas, agents };
}

export interface TeamKebeles {
  /** True until My Teams answers. */
  loading: boolean;
  error: string | null;
  rows: TeamKebeleRow[];
  /** The Woreda codes in scope. */
  woredas: string[];
  /** Woreda code → name, from the DAs' rows. */
  woredaNames: Record<string, string>;
}

/**
 * The kebeles of the user's team, with their DAs and farmers, from My Teams. The kebeles come from the geo Master Data
 * of every Woreda in scope (the team's, plus `extraWoredas`), so a kebele with no DA is listed too; where the Master
 * Data cannot be read, the kebeles the DAs are posted to stand in.
 */
export function useTeamKebeles(extraWoredas: string[] = []): TeamKebeles {
  const [team, setTeam] = useState<{ areas: string[]; agents: ApiAgent[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    fetchWholeTeam()
      .then((t) => current && setTeam(t))
      .catch((err: unknown) => current && setError(err instanceof Error ? err.message : "Please try again in a moment."));
    return () => {
      current = false;
    };
  }, []);

  const extraKey = [...new Set(extraWoredas.filter(Boolean))].sort((a, b) => a.localeCompare(b)).join(",");
  const woredas = useMemo(
    () => teamWoredas([...(team?.areas ?? []), ...(extraKey ? extraKey.split(",") : [])], team?.agents ?? []),
    [team, extraKey],
  );
  const geoKebeles = useGeoChildren("kebele", woredas);
  const rows = useMemo(() => (team ? kebeleRowsFromTeam(team.agents, geoKebeles ?? []) : []), [team, geoKebeles]);
  const woredaNames = useMemo(
    () => Object.fromEntries((team?.agents ?? []).filter((a) => a.woreda && a.woreda_name).map((a) => [a.woreda as string, a.woreda_name as string])),
    [team],
  );

  return { loading: team === null && error === null, error, rows, woredas, woredaNames };
}
