import { useEffect, useState } from "react";
import { listGatherings, type ApiGathering, type GatheringQuery } from "@/features/farmers";
import { loadKebeleNames } from "@/features/visits";

// One GET /gatherings for the planner, with the same date / from+to / da_id as the visits; read again on `reload`.
export function usePlannerGatherings(query: GatheringQuery, reload: number) {
  const key = JSON.stringify(query);
  const [state, setState] = useState<{ items: ApiGathering[]; error: string | null } | null>(null);

  useEffect(() => {
    let current = true;
    listGatherings(JSON.parse(key) as GatheringQuery)
      .then(async (items) => {
        await loadKebeleNames(items.map((g) => g.kebele));
        if (current) setState({ items, error: null });
      })
      .catch((err: unknown) => current && setState({ items: [], error: err instanceof Error ? `Gatherings: ${err.message}` : "Could not load gatherings." }));
    return () => {
      current = false;
    };
  }, [key, reload]);

  return { items: state?.items ?? [], error: state?.error ?? null, loading: state === null };
}
