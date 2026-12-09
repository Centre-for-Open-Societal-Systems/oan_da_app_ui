import { useAuthStore } from "@/store/useAuthStore";
import type { ApiVisit } from "./api";
import { loadKebeleNames } from "./kebeleNames";

// A visit planned from the portal is saved without a Kebele (POST /visits takes none), so GET /visits answers
// "kebele": null for it. For the screens such a visit shows the signed-in user's Kebele from /me. Display only:
// nothing is saved, and a visit that has a Kebele keeps it.

/** The visits with an empty Kebele given the signed-in user's Kebele from /me; unchanged when /me has none. */
export async function withVisitKebeles(visits: ApiVisit[]): Promise<ApiVisit[]> {
  const own = useAuthStore.getState().profile?.kebeles?.[0]?.code;
  if (!own || !visits.some((v) => !v.kebele)) return visits;
  await loadKebeleNames([own]);
  return visits.map((v) => (v.kebele ? v : { ...v, kebele: own }));
}
