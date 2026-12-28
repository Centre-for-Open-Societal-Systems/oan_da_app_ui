/** English source text -> its translation. The rows of the translation sheet. */
export type Dictionary = Record<string, string>;
export type Translate = (text: string) => string;

const PLACEHOLDER = /\{[^{}]*\}/g;
const LETTERS = /\p{L}/u;
/** Texts longer than this are data (notes, article bodies), not labels. */
const MAX_LENGTH = 400;
const CACHE_SIZE = 5000;

interface Pattern {
  match: RegExp;
  names: string[];
  translation: string;
  /** Letters outside the placeholders: the more of them, the surer the match. */
  weight: number;
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A source with placeholders, e.g. "Request failed ({status}).", as a pattern for the finished sentence. */
function patternOf(source: string, translation: string): Pattern | null {
  const names = source.match(PLACEHOLDER);
  if (!names) return null;
  const literals = source.split(PLACEHOLDER);
  const weight = (literals.join("").match(/\p{L}/gu) ?? []).length;
  // "{count} {label}" would match any two words.
  if (weight < 4) return null;
  return { match: new RegExp(`^${literals.map(escape).join("(.+?)")}$`), names, translation, weight };
}

/**
 * Translates a text shown on screen. A text the dictionary does not have is returned as it is, so data
 * (names, ids, numbers) and texts still missing from the sheet stay readable.
 */
export function createTranslator(dictionary: Dictionary): Translate {
  const exact = new Map(Object.entries(dictionary));
  const patterns = Object.entries(dictionary)
    .map(([source, translation]) => patternOf(source, translation))
    .filter((p): p is Pattern => p !== null)
    .sort((a, b) => b.weight - a.weight);
  const cache = new Map<string, string>();

  function lookup(core: string): string | undefined {
    const direct = exact.get(core);
    if (direct !== undefined) return direct;
    // "Email:" or "Email *": the label itself, with its mark kept.
    const mark = core.match(/^(.*?\p{L}.*?)(\s*[:*…]+)$/u);
    if (mark) {
      const label = exact.get(mark[1]);
      if (label !== undefined) return label + mark[2];
    }
    for (const pattern of patterns) {
      const found = pattern.match.exec(core);
      if (!found) continue;
      const values = new Map(pattern.names.map((name, i) => [name, exact.get(found[i + 1]) ?? found[i + 1]]));
      return pattern.translation.replace(PLACEHOLDER, (name) => values.get(name) ?? name);
    }
    return undefined;
  }

  return (text) => {
    if (text.length > MAX_LENGTH || !LETTERS.test(text)) return text;
    const cached = cache.get(text);
    if (cached !== undefined) return cached;
    const core = text.trim();
    const translated = lookup(core);
    const result = translated === undefined ? text : text.replace(core, () => translated);
    if (cache.size >= CACHE_SIZE) cache.clear();
    cache.set(text, result);
    return result;
  };
}
