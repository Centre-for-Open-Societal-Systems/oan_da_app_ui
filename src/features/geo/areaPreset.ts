// The user's own area as a form's Region > Zone > Woreda > Kebele fields start with. GET /me names the place of the
// user's DA Hierarchy node with geo Master Data codes (Region ET01 > Zone ET0101 > Woreda ET010101 > Kebele ET0101…).

export const AREA_LEVELS = ["region", "zone", "woreda", "kebele"] as const;
export type AreaLevel = (typeof AREA_LEVELS)[number];

export const AREA_LABELS: Record<AreaLevel, string> = { region: "Region", zone: "Zone", woreda: "Woreda", kebele: "Kebele" };

/** One area: its geo Master Data code and display name (the name may be empty until the Master Data is read). */
export interface AreaPick {
  code: string;
  name: string;
}

/** The levels fixed by the user's own area; the levels left out are picked. */
export type AreaPreset = Partial<Record<AreaLevel, AreaPick>>;

/** What a form's area fields hold: each level's area, or null while none is chosen. */
export type AreaSelection = Record<AreaLevel, AreaPick | null>;

export const EMPTY_AREA: AreaSelection = { region: null, zone: null, woreda: null, kebele: null };

/** A geo Master Data code: ET, then the digits of each level. */
export const GEO_CODE = /^ET\d+$/;

type Ref = { id: string; name: string } | null | undefined;
type Location = Partial<Record<AreaLevel, Ref>> | null | undefined;

const toPick = (ref: Ref): AreaPick | undefined => (ref?.id ? { code: ref.id, name: ref.name ?? "" } : undefined);

/**
 * The levels GET /me gives: each one is the user's own and locked. A level /me does not give is not in the preset, so
 * it is an input, wherever it sits (the same rule as ownAreaScope).
 */
export function userAreaPreset(location: Location): AreaPreset {
  const preset: AreaPreset = {};
  for (const level of AREA_LEVELS) {
    const pick = toPick(location?.[level]);
    if (pick) preset[level] = pick;
  }
  return preset;
}

/** The levels of a form that asks down to `depth`, e.g. ["region", "zone", "woreda"] for "woreda". */
export const levelsDownTo = (depth: AreaLevel): AreaLevel[] => AREA_LEVELS.slice(0, AREA_LEVELS.indexOf(depth) + 1);

/**
 * A geo code with the codes of the levels above it, e.g. Woreda ET040101 → { region ET04, zone ET0401, woreda ET040101 }.
 * Empty for a code that is not a geo Master Data code.
 */
export function areaCodesOf(code: string | null | undefined): Partial<Record<AreaLevel, string>> {
  if (!code || !GEO_CODE.test(code) || code.length < 4) return {};
  const out: Partial<Record<AreaLevel, string>> = { region: code.slice(0, 4) };
  if (code.length >= 6) out.zone = code.slice(0, 6);
  if (code.length >= 8) out.woreda = code.slice(0, 8);
  if (code.length > 8) out.kebele = code;
  return out;
}
