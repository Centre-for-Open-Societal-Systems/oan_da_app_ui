import { ownAreaScope, type OwnAreaLocation } from "@/features/geo";
import type { PlanArea } from "./planVisit";

/** The area levels the signed-in user sees, and the ones that are their own (locked to the /me location). */
export interface PlanAreaScope {
  levels: (keyof PlanArea)[];
  locked: Partial<Record<keyof PlanArea, { id: string; name: string }>>;
}

/** The Plan a Visit area: the levels /me does not give (ownAreaScope, the shared rule). */
export function visitAreaScope(location: OwnAreaLocation): PlanAreaScope {
  return ownAreaScope(location);
}
