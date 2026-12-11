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


/**
 * The levels the user's own area fixes (ownAreaScope): the levels GET /me gives, and a level it leaves out that a code
 * below it fills. Each is locked; the others are inputs.
 */
export function userAreaPreset(location: Location): AreaPreset {
  return Object.fromEntries(
    Object.entries(ownAreaScope(location).locked).map(([level, area]) => [level, { code: area.id, name: area.name }]),
  ) as AreaPreset;
}

/** The /me location: each level's area, or null for a level it does not set. */
export type OwnAreaLocation = Partial<Record<AreaLevel, { id: string; name?: string } | null>> | null | undefined;

export interface OwnAreaScope {
  /** The levels the user chooses (inputs): the levels neither /me nor a code below it fills. */
  levels: AreaLevel[];
  /** The levels locked to the user's own area: the codes /me gives, and the parents of them. A name is /me's, else the code. */
  locked: Partial<Record<AreaLevel, { id: string; name: string }>>;
}

/**
 * The one rule for an area input on any screen, read from GET /me alone (no role check): a level /me gives is the
 * user's own and is locked (not an input). A level /me does not give is derived from the code of the deepest level
 * below it that /me does give (a Woreda ET040101 gives its Zone ET0401 and Region ET04); only a level no such code can
 * fill stays an input. Admin (nothing in /me): all four levels are inputs. Lives here (not in ownArea.ts) so that
 * userAreaPreset and the rule cannot import each other.
 */
export function ownAreaScope(location: OwnAreaLocation): OwnAreaScope {
  const given: Partial<Record<AreaLevel, { id: string; name: string }>> = {};
  for (const level of AREA_LEVELS) {
    const id = location?.[level]?.id;
    if (id) given[level] = { id, name: location?.[level]?.name ?? id };
  }

  const locked: OwnAreaScope["locked"] = { ...given };
  for (const [i, level] of AREA_LEVELS.entries()) {
    if (locked[level]) continue;
    // The deepest level below this one that /me gives: its code holds this level's code.
    const below = AREA_LEVELS.slice(i + 1).reverse().find((l) => given[l]);
    const code = below ? areaCodesOf(given[below]?.id)[level] : undefined;
    if (code) locked[level] = { id: code, name: code };
  }

  const levels = AREA_LEVELS.filter((l) => !locked[l]);
  return { levels: [...levels], locked };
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
