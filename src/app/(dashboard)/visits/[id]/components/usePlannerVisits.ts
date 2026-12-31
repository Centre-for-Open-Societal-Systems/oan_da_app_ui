import { useEffect, useState } from "react";
import { listAllVisits, withVisitKebeles, type ApiVisit, type VisitQuery } from "@/features/visits";

// Every GET /visits page for the planner (not only the first 500), read again when the query or `reload` changes. The
// old rows stay until the new ones land.
export function usePlannerVisits(query: Omit<VisitQuery, "limit" | "start">, reload: number) {
  const key = JSON.stringify(query);
  const [state, setState] = useState<{ items: ApiVisit[]; error: string | null } | null>(null);

  useEffect(() => {
    let current = true;
    // A visit saved without a Kebele shows its DA's (withVisitKebeles).
    listAllVisits(JSON.parse(key) as Omit<VisitQuery, "limit" | "start">)
      .then(({ items }) => withVisitKebeles(items))
      .then((items) => current && setState({ items, error: null }))
      .catch((err: unknown) => current && setState({ items: [], error: err instanceof Error ? err.message : "Could not load visits." }));
    return () => {
      current = false;
    };
  }, [key, reload]);

  return { items: state?.items ?? [], error: state?.error ?? null, loading: state === null };
}
