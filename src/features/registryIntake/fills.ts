import { catalogValue, type CatalogValue, type IntakeCatalogs } from "./catalogs";
import { listKey, type IntakeField, type IntakeForm, type IntakeSection } from "./form";
import { isBlank, type IntakeRow, type IntakeValues } from "./rules";

// What a new row of a list section starts with, as its columns' oan-fill says, and the dates a season dropdown puts
// into its row (oan-season-dates). Everything stays editable; nothing is filled over what the user typed.
//   oan-fill "season":  the value of the form's own season field (a one-row section field on the same Master Data list:
//                       production_season for a CROP_SEASON column).
//   oan-fill "earlier": the same column of the row above; for a table's first row, of the first row of an earlier table.

/** The one-row field a "season" column takes its value from: one on the same list, else one of the same name. */
function seasonSource(form: IntakeForm, column: IntakeField): { section: IntakeSection; field: IntakeField } | undefined {
  const own = form.sections.filter((s) => !s.isList).flatMap((section) => section.fields.map((field) => ({ section, field })));
  const attribute = column.catalog?.attribute;
  return (attribute ? own.find((f) => f.field.catalog?.attribute === attribute) : undefined) ?? own.find((f) => f.field.name === column.name);
}

/** The value an "earlier" column starts with: the row above, else the first row of an earlier table holding it. */
function earlierValue(form: IntakeForm, values: IntakeValues, section: IntakeSection, name: string): string | undefined {
  const above = values[section.id]?.at(-1)?.[name];
  if (!isBlank(above)) return above;
  const at = form.sections.findIndex((s) => s.id === section.id);
  for (const earlier of form.sections.slice(0, Math.max(0, at))) {
    if (!earlier.isList || !earlier.fields.some((f) => f.name === name)) continue;
    const first = values[earlier.id]?.[0]?.[name];
    if (!isBlank(first)) return first;
  }
  return undefined;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** A month as a number 1–12: "6", "06", "June", "Jun". */
function monthOf(value: unknown): number | undefined {
  if (isBlank(value)) return undefined;
  const textValue = String(value).trim().toLowerCase();
  const n = /^\d{1,2}$/.test(textValue) ? Number(textValue) : MONTHS.indexOf(textValue.slice(0, 3)) + 1;
  return n >= 1 && n <= 12 ? n : undefined;
}

/**
 * Where a season starts or ends in its year, from the attributes of its CROP_SEASON value: `{side}_month` and
 * `{side}_day`, or one date in `{side}_date` / `{side}` / `{side}_gc` as YYYY-MM-DD, MM-DD or DD/MM[/YYYY].
 */
export function seasonMonthDay(attributes: Record<string, unknown>, side: "start" | "end"): { month: number; day: number } | undefined {
  const month = monthOf(attributes[`${side}_month`]);
  const day = Number(attributes[`${side}_day`]);
  if (month && day >= 1 && day <= 31) return { month, day };
  const raw = [attributes[`${side}_date`], attributes[side], attributes[`${side}_gc`]].find((v) => !isBlank(v));
  if (raw === undefined) return undefined;
  const textValue = String(raw).trim();
  let m: RegExpExecArray | null;
  let found: { month: number; day: number } | undefined;
  if ((m = /^\d{4}-(\d{1,2})-(\d{1,2})/.exec(textValue)) || (m = /^(\d{1,2})-(\d{1,2})$/.exec(textValue))) found = { month: Number(m[1]), day: Number(m[2]) };
  else if ((m = /^(\d{1,2})\/(\d{1,2})(?:\/\d{4})?$/.exec(textValue))) found = { month: Number(m[2]), day: Number(m[1]) };
  return found && found.month >= 1 && found.month <= 12 && found.day >= 1 && found.day <= 31 ? found : undefined;
}

/** The year a value of the form's year field stands for: a Gregorian-year attribute, else the first 4-digit year in it. */
export function yearOf(value: CatalogValue | undefined, held: string): number | undefined {
  const attributes = value?.attributes ?? {};
  const candidates = [attributes.gregorian_year, attributes.year_gc, attributes.gc_year, attributes.year, value?.code, value?.name, held];
  for (const c of candidates) {
    const m = isBlank(c) ? null : /\b(\d{4})\b/.exec(String(c));
    if (m) return Number(m[1]);
  }
  return undefined;
}

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * The start and end dates a season dropdown puts into its row: the picked season's start and end, in the year the form's
 * year field holds. A season that ends before it starts (over the new year) ends in the next year. Nothing when the
 * season, the year or the season's dates are not known.
 */
export function seasonDatesPatch(form: IntakeForm, values: IntakeValues, field: IntakeField, row: IntakeRow, catalogs: IntakeCatalogs): IntakeRow {
  const dates = field.seasonDates;
  const held = row[field.name];
  if (!dates || isBlank(held)) return {};
  const key = listKey(field, row);
  const season = catalogValue(key ? catalogs[key] : undefined, held);
  const yearHolder = form.sections.filter((s) => !s.isList).flatMap((s) => s.fields.map((f) => ({ s, f }))).find(({ f }) => f.name === dates.year);
  const yearHeld = yearHolder ? values[yearHolder.s.id]?.[0]?.[dates.year] : undefined;
  if (!season || !yearHolder || isBlank(yearHeld)) return {};
  const yearKey = listKey(yearHolder.f, values[yearHolder.s.id]?.[0]);
  const year = yearOf(catalogValue(yearKey ? catalogs[yearKey] : undefined, yearHeld), String(yearHeld));
  const start = seasonMonthDay(season.attributes, "start");
  const end = seasonMonthDay(season.attributes, "end");
  if (!year || !start || !end) return {};
  const endYear = end.month * 100 + end.day < start.month * 100 + start.day ? year + 1 : year;
  return { [dates.start]: `${year}-${pad(start.month)}-${pad(start.day)}`, [dates.end]: `${endYear}-${pad(end.month)}-${pad(end.day)}` };
}

/**
 * The row a list section starts a new entry with: its "season" columns take the form's season, its "earlier" columns
 * the row above (or an earlier table's first row), and a season column's dates fill what is still empty.
 */
export function newRowValues(form: IntakeForm, values: IntakeValues, section: IntakeSection, catalogs: IntakeCatalogs): IntakeRow {
  const row: IntakeRow = {};
  for (const field of section.fields) {
    if (field.fill === "earlier") {
      const earlier = earlierValue(form, values, section, field.name);
      if (earlier !== undefined) row[field.name] = earlier;
    } else if (field.fill === "season") {
      const source = seasonSource(form, field);
      const season = source ? values[source.section.id]?.[0]?.[source.field.name] : undefined;
      if (!isBlank(season)) row[field.name] = season!;
    }
  }
  for (const field of section.fields) {
    if (!field.seasonDates) continue;
    for (const [name, date] of Object.entries(seasonDatesPatch(form, values, field, row, catalogs))) if (isBlank(row[name])) row[name] = date;
  }
  return row;
}
