// The one rule for an area input on any screen, read from GET /me alone (no role check): a level /me gives is the
// user's own and is not an input; every level /me does not give is an input the user chooses from the geo lists,
// wherever it sits (a missing Zone between a Region and a Woreda is an input too).
// Admin (nothing in /me): all four levels are inputs. Supervisor (Region, Zone in /me): Woreda and Kebele. DA (up to
// Woreda in /me): Kebele. Pure: the hook around it is useOwnArea, and the Plan a Visit area uses the same rule.

import { AREA_LEVELS, type AreaLevel } from "./areaPreset";

/** The /me location: each level's area, or null for a level it does not set. */
export type OwnAreaLocation = Partial<Record<AreaLevel, { id: string; name?: string } | null>> | null | undefined;

export interface OwnAreaScope {
  /** The levels the user chooses (inputs): every level /me does not give. */
  levels: AreaLevel[];
  /** The levels /me gives: the user's own code, with its name when /me gives one (else the code). */
  locked: Partial<Record<AreaLevel, { id: string; name: string }>>;
}

export function ownAreaScope(location: OwnAreaLocation): OwnAreaScope {
  const levels = AREA_LEVELS.filter((l) => !location?.[l]?.id);
  const locked = Object.fromEntries(
    AREA_LEVELS.filter((l) => !levels.includes(l)).map((l) => [l, { id: location?.[l]?.id as string, name: location?.[l]?.name ?? (location?.[l]?.id as string) }]),
  ) as OwnAreaScope["locked"];
  return { levels: [...levels], locked };
}
