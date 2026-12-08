import { useEffect, useMemo, useState } from "react";
import { listMyTeam, type ApiAgent } from "@/features/agents";
import { useGeoChildren } from "@/features/geo";
import { kebeleRowsFromTeam, teamWoredas, type TeamKebeleRow } from "./teamKebeles";

/** My Teams pages hold at most 500 DAs. */
const PAGE = 500;

/**
 * Every DA of the user's team (GET /agents/my-team, page by page) and the Woredas the API names for it. `areas` are
 * Woreda codes only for a "woreda" team (a Supervisor); a DA's "kebele" team names their Kebele there instead.
 */
async function fetchWholeTeam(): Promise<{ areas: string[]; agents: ApiAgent[] }> {
  const first = await listMyTeam({ limit: PAGE, start: 0 });
  const agents = [...first.agents];
  while (agents.length < first.total) {
    const next = await listMyTeam({ limit: PAGE, start: agents.length });
    if (next.agents.length === 0) break;
    agents.push(...next.agents);
  }
  return { areas: first.team === "woreda" ? first.areas : [], agents };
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

  const extraKey = [...new Set(extraWoredas.filter(Boolean))].sort().join(",");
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
