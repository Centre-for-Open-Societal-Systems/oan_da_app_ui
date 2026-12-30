import { attributeText, catalogValue, type CatalogValue, type IntakeCatalogs } from "./catalogs";
import { listKey, type IntakeCondition, type IntakeField, type IntakeForm, type IntakeSection } from "./form";
import { lacksIncidents, sowingLands, staleSowingLand } from "./sowing";

// What the form's own rules say about a row: which fields show, which are required, what a dropdown offers, and the
// values the form works out itself (an age, an animal's species, a next due date). Everything is read from the widget
// definitions of the rendered form; no field of a particular registry is named here.

/** One row of a section as the screen holds it. Keys starting with "@" are the screen's own and are never saved. */
export type IntakeRow = Record<string, string>;
/** Section id → rows. A one-row section always holds one. */
export type IntakeValues = Record<string, IntakeRow[]>;
export interface IntakeChoice {
  value: string;
  label: string;
}

export const isBlank = (value: unknown): boolean => value === undefined || value === null || String(value).trim() === "";

/**
 * A multi-select holds its values in the row as a JSON array ("" when none is picked), since a row keeps strings.
 * A plain string (a single value from an older draft) reads as one value.
 */
export function multiValues(value: string | undefined): string[] {
  if (isBlank(value)) return [];
  const text = String(value).trim();
  if (text.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (Array.isArray(parsed)) return parsed.map(String).filter((v) => !isBlank(v));
    } catch {
      // Not a list after all: one value.
    }
  }
  return [text];
}
export const multiValue = (values: string[]): string => (values.length ? JSON.stringify(values) : "");
const list = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : [String(value)]);
/**
 * How a value is compared with the one another list names it by. Master Data spells the same value differently
 * from list to list (a species is "Goat" in the species list and "GOATS" on a vaccine), so letter case and a
 * plural "s" do not count.
 */
const sameAs = (value: string): string => value.trim().toLowerCase().replace(/s$/, "");

/**
 * The row key holding the other spellings of a dropdown's value (deriveValues): stored value → [id, code, name] of the
 * Master Data value, or [value, label] of a fixed option. A rule names a value by its code ("DISEASE") while the
 * dropdown may store its id, so a rule compares with every spelling.
 */
export const spellingsKey = (name: string) => `@spellings.${name}`;

function spellingsOf(row: IntakeRow, field: string, one: string): string[] {
  const raw = row[spellingsKey(field)];
  if (!raw) return [one];
  try {
    const known = (JSON.parse(raw) as Record<string, string[]>)[one];
    return known ? [one, ...known] : [one];
  } catch {
    return [one];
  }
}

const sameText = (a: string, b: string) => a === b || a.trim().toLowerCase() === b.trim().toLowerCase();

/** Whether a rule's condition holds for a row; undefined for an operator the screen does not know, so the rule is ignored. */
export function conditionHolds(condition: IntakeCondition, row: IntakeRow): boolean | undefined {
  const value = row[condition.field];
  const held = isBlank(value) ? "" : String(value);
  // A multi-select holds several values: a condition holds when it holds for one of them.
  const many = held.startsWith("[") ? multiValues(held) : null;
  // A value counts as any of its spellings (the id a dropdown stores, its code, its name).
  const any = (test: (spelling: string) => boolean) =>
    (many ?? [held]).some((one) => (one === "" ? test(one) : spellingsOf(row, condition.field, one).some(test)));
  const is = (spelling: string, wanted: unknown) => sameText(spelling, String(wanted));
  switch (condition.operator) {
    case "empty": return many ? many.length === 0 : held === "";
    case "notEmpty": return many ? many.length > 0 : held !== "";
    case "equals": return any((one) => is(one, condition.value));
    case "notEquals": return !any((one) => is(one, condition.value));
    case "contains": return any((one) => one.includes(String(condition.value)));
    case "in": return any((one) => list(condition.value).some((v) => is(one, v)));
    case "notIn": return !any((one) => list(condition.value).some((v) => is(one, v)));
    default: return undefined;
  }
}

/**
 * Whether a filter rules a row out. `target` is the row being filled in: a filter with `when` applies only while `when`
 * holds for it (and not at all when that row is not known). The filter itself is checked against `row`.
 */
export function filterExcludes(condition: IntakeCondition, row: IntakeRow, target?: IntakeRow): boolean {
  if (condition.when && !(target && conditionHolds(condition.when, target) === true)) return false;
  return conditionHolds(condition, row) === false;
}

const ruleHolds = (field: IntakeField, action: string, row: IntakeRow) =>
  field.rules.filter((r) => r.action === action).map((r) => conditionHolds(r.condition, row)).filter((held): held is boolean => held !== undefined);

/** A field shows unless a hide rule holds or one of its show rules does not. */
export function isFieldVisible(field: IntakeField, row: IntakeRow): boolean {
  if (field.hidden) return false;
  // oan-hide-when-empty: a filled column with nothing in it (the land picked has no other Kebele).
  if (field.hideWhenEmpty && isBlank(row[field.name])) return false;
  if (ruleHolds(field, "hide", row).some(Boolean)) return false;
  return ruleHolds(field, "show", row).every(Boolean);
}

/** Required by the widget itself, or by a require rule that holds for this row. A read-only field is never asked for. */
export function isFieldRequired(field: IntakeField, row: IntakeRow): boolean {
  return !field.readOnly && (field.required || ruleHolds(field, "require", row).some(Boolean));
}

/**
 * What a Master Data dropdown holds for a value, and so what its option's value is: the value's `code` from
 * get_master_data (HEALTHY, not LIVESTOCK_HEALTH_STATUS_HEALTHY), whatever valueKey the form names. The registry takes
 * the code; the rules, filters and pickers find a value by its id or its code, so either reads the same.
 */
const storedValue = (_field: IntakeField, value: CatalogValue): string => value.code;

/** The list a dropdown offers on this row (the zones of the region it holds); none while it is not read. */
function listOf(field: IntakeField | undefined, row: IntakeRow | undefined, catalogs: IntakeCatalogs): CatalogValue[] | undefined {
  const key = field && listKey(field, row);
  return key ? catalogs[key] : undefined;
}

/** The catalog value a field of the row holds, when that field is a dropdown. */
function pickedValue(section: IntakeSection, name: string, row: IntakeRow, catalogs: IntakeCatalogs, listId?: string): CatalogValue | undefined {
  const list = listId ? catalogs[listId] : listOf(section.fields.find((f) => f.name === name), row, catalogs);
  return catalogValue(list, row[name]);
}

/**
 * What a dropdown offers for this row: the form's fixed options, or the Master Data list after the form's own
 * narrowing: hide-values, filter-by (breeds of the species picked) and options-by (sexes by species). Filter-by is
 * applied as the form states it, also when it leaves nothing. An options-by that would leave no value is dropped. The
 * row's current value is always kept.
 */
export function fieldChoices(section: IntakeSection, field: IntakeField, row: IntakeRow, catalogs: IntakeCatalogs): IntakeChoice[] {
  if (field.options) return field.options.map((o) => ({ value: o.value, label: o.label }));
  if (!field.catalog) return [];
  const all = listOf(field, row, catalogs) ?? [];
  let values = all.filter((v) => !field.hideValues.includes(v.id) && !field.hideValues.includes(v.code));

  // widget-filter-by, as the form states it: `field` is the field of the row whose value filters this list, `attribute`
  // the key of each value's attributes (get_master_data) it is compared with.
  //  - `field` holds a value: only the values whose `attribute` is that value.
  //  - `field` is empty: only the values that carry no such attribute, when fallback is "unattributed"; none otherwise.
  //  - `alternatives` are other attribute names tried in turn; `lenient` filters nothing when no value carries any of them.
  const by = field.filterBy;
  const names = by ? [by.attribute, ...(by.alternatives ?? [])] : [];
  const attributeOf = (v: CatalogValue) => names.map((n) => v.attributes[n]).find((a) => !isBlank(a)) ?? v.parent;
  if (by && !(by.lenient && !values.some((v) => !isBlank(attributeOf(v))))) {
    if (isBlank(row[by.field])) {
      if (by.fallback !== "all") values = by.fallback === "unattributed" ? values.filter((v) => isBlank(attributeOf(v))) : [];
    } else {
      const picked = pickedValue(section, by.field, row, catalogs);
      const keys = (picked ? [picked.id, picked.code, picked.name] : [String(row[by.field])]).map(sameAs);
      values = values.filter((v) => !isBlank(attributeOf(v)) && list(attributeOf(v)).some((a) => keys.includes(sameAs(a))));
    }
  }

  const options = field.optionsBy;
  if (options) {
    const picked = options.field ? pickedValue(section, options.field, row, catalogs, options.list) : undefined;
    const key = picked && options.attribute ? picked.attributes[options.attribute] : undefined;
    const allowed = (key !== undefined && key !== null && options.values[attributeText(key)]) || options.fallback;
    const narrowed = values.filter((v) => allowed.includes(v.id) || allowed.includes(v.code));
    if (narrowed.length) values = narrowed;
  }

  const choices = values.map((v) => ({ value: storedValue(field, v), label: v.name }));
  if (field.kind === "multi") {
    // Values picked before that the list no longer offers stay, so they can be seen and taken out.
    const held = multiValues(row[field.name]).filter((v) => !choices.some((c) => c.value === v));
    return [...held.map((v) => ({ value: v, label: catalogValue(all, v)?.name ?? v })), ...choices];
  }
  const current = row[field.name];
  if (isBlank(current) || choices.some((c) => c.value === current)) return choices;
  return [{ value: current, label: catalogValue(all, current)?.name ?? current }, ...choices];
}

/** What a stored value reads as: the list's name for it, the fixed option's label, else the value itself. `row` is the row it is on. */
export function displayValue(field: IntakeField, value: string | undefined, catalogs: IntakeCatalogs, row?: IntakeRow): string {
  if (isBlank(value)) return "";
  const list = listOf(field, row, catalogs);
  if (field.kind === "multi") return multiValues(value).map((v) => catalogValue(list, v)?.name ?? v).join(", ");
  if (field.options) return field.options.find((o) => o.value === value)?.label ?? String(value);
  if (field.catalog) return catalogValue(list, value)?.name ?? String(value);
  return String(value);
}

// ── Values the form works out ───────────────────────────────────────────────────────────────────────────

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})/;

export function todayIso(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

/** "3 years 2 months" from a date of birth; days under a month; empty for a date that is missing or ahead. */
export function ageFrom(date: string | undefined, today: string = todayIso()): string {
  const born = ISO_DATE.exec(date ?? "");
  const now = ISO_DATE.exec(today);
  if (!born || !now) return "";
  const [by, bm, bd] = born.slice(1).map(Number);
  const [ny, nm, nd] = now.slice(1).map(Number);
  let months = (ny - by) * 12 + (nm - bm) - (nd < bd ? 1 : 0);
  if (months < 0) return "";
  if (months === 0) {
    const days = Math.round((Date.UTC(ny, nm - 1, nd) - Date.UTC(by, bm - 1, bd)) / 86_400_000);
    return days < 0 ? "" : `${days} day${days === 1 ? "" : "s"}`;
  }
  const years = Math.floor(months / 12);
  months %= 12;
  const parts = [years ? `${years} year${years === 1 ? "" : "s"}` : "", months ? `${months} month${months === 1 ? "" : "s"}` : ""];
  return parts.filter(Boolean).join(" ");
}

function addDays(date: string, days: number): string {
  const parts = ISO_DATE.exec(date);
  if (!parts || !Number.isFinite(days)) return "";
  const at = new Date(Date.UTC(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]) + days));
  return at.toISOString().slice(0, 10);
}

/**
 * How a row of a picker's source section is named: its `matchField`, else its first other identifier field (an animal
 * without an ear tag is known by its secondary identifier).
 */
export function sourceKey(source: IntakeSection | undefined, row: IntakeRow, matchField: string): string {
  if (!isBlank(row[matchField])) return row[matchField];
  const other = source?.fields.find((f) => f.name !== matchField && /identifier/i.test(f.name) && !isBlank(row[f.name]));
  return other ? row[other.name] : "";
}

/**
 * Whether a picker can offer a row of its source section: every value it would copy into a dropdown of this section
 * must still be on that dropdown's list, or the registry refuses the new row that carries it. A list that was not read
 * rules nothing out.
 */
export function pickerAccepts(section: IntakeSection, picker: IntakeField, source: IntakeRow, catalogs: IntakeCatalogs): boolean {
  if (!picker.autofill) return true;
  return Object.entries(picker.autofill.fields).every(([target, from]) => {
    const list = listOf(section.fields.find((f) => f.name === target), source, catalogs);
    return !list || isBlank(source[from]) || !!catalogValue(list, source[from]);
  });
}

/**
 * What a picker offers: the rows of its source section entered in this form, once each, leaving out the rows its
 * filter excludes and the ones holding a value the form no longer lists. Each is named by its identifier, with what the
 * picker copies from it. `target` is the row the picker is on: a filter with `when` reads it (females only for a BIRTH).
 */
export function pickerChoices(form: IntakeForm, section: IntakeSection, picker: IntakeField, values: IntakeValues, catalogs: IntakeCatalogs, target?: IntakeRow): IntakeChoice[] {
  if (!picker.autofill) return [];
  const { sourceSectionId, matchField, fields } = picker.autofill;
  const source = form.sections.find((s) => s.id === sourceSectionId);
  const seen = new Set<string>();
  return (values[sourceSectionId] ?? []).flatMap((row) => {
    const key = sourceKey(source, row, matchField);
    if (!key || seen.has(key) || picker.optionFilter.some((c) => filterExcludes(c, row, target)) || !pickerAccepts(section, picker, row, catalogs)) return [];
    seen.add(key);
    const about = Object.values(fields).flatMap((name) => {
      const from = source?.fields.find((f) => f.name === name);
      const shown = from ? displayValue(from, row[name], catalogs, row) : (row[name] ?? "");
      return shown ? [shown] : [];
    });
    return [{ value: key, label: [key, ...about].join(" · ") }];
  });
}

function deriveRow(form: IntakeForm, section: IntakeSection, row: IntakeRow, done: IntakeValues, catalogs: IntakeCatalogs): IntakeRow {
  const next = { ...row };
  for (const field of section.fields) {
    // A dropdown holds the value's code; an id kept from before (a draft) is read as the code it names.
    if (field.catalog && !isBlank(next[field.name])) {
      const list = listOf(field, next, catalogs);
      const asCode = (one: string) => catalogValue(list, one)?.code ?? one;
      next[field.name] = field.kind === "multi" ? multiValue(multiValues(next[field.name]).map(asCode)) : asCode(String(next[field.name]));
    }
    if (field.options || field.catalog) {
      const spellings: Record<string, string[]> = {};
      for (const one of field.kind === "multi" ? multiValues(next[field.name]) : isBlank(next[field.name]) ? [] : [String(next[field.name])]) {
        const option = field.options?.find((o) => o.value === one);
        const picked = field.catalog ? catalogValue(listOf(field, next, catalogs), one) : undefined;
        const all = option ? [option.label, String(option.raw)] : picked ? [picked.id, picked.code, picked.name] : [];
        if (all.length) spellings[one] = all.filter((s) => !isBlank(s));
      }
      if (Object.keys(spellings).length) next[spellingsKey(field.name)] = JSON.stringify(spellings);
      else delete next[spellingsKey(field.name)];
    }
    if (field.defaultToday && isBlank(next[field.name])) next[field.name] = todayIso();
    if (field.copyAttributes) {
      const picked = pickedValue(section, field.name, next, catalogs);
      const { column, attributes } = field.copyAttributes;
      next[column] = picked ? attributes.filter((a) => picked.attributes[a] !== undefined && picked.attributes[a] !== null).map((a) => `${a}=${attributeText(picked.attributes[a])}`).join(";") : "";
    }
    if (field.ageFrom) next[field.name] = ageFrom(next[field.ageFrom]);
    if (field.autofill) {
      const { matchField, sourceSectionId, fields } = field.autofill;
      const source = form.sections.find((s) => s.id === sourceSectionId);
      const offered = done[sourceSectionId] ?? [];
      const match = isBlank(next[field.name]) ? undefined : offered.find((r) => sourceKey(source, r, matchField) === next[field.name]);
      for (const [target, from] of Object.entries(fields)) next[target] = match?.[from] ?? "";
    }
    if (field.dateOffset && isBlank(next[field.name])) {
      const { baseField, daysKey, optionsField } = field.dateOffset;
      const days = Number(pickedValue(section, optionsField, next, catalogs)?.attributes[daysKey]);
      if (!isBlank(next[baseField]) && Number.isFinite(days) && days > 0) next[field.name] = addDays(next[baseField], days);
    }
  }
  return next;
}

/**
 * The values with everything the form works out filled in: today's date where it is the default, an age from its date,
 * the attributes a rule reads, what an animal picker copies, a suggested next date. What the user typed is never
 * replaced, except the columns the form itself owns. Sections are worked through in form order, so a row that copies
 * from an earlier section sees that section's worked-out values.
 */
export function deriveValues(form: IntakeForm, values: IntakeValues, catalogs: IntakeCatalogs): IntakeValues {
  const done: IntakeValues = { ...values };
  for (const section of form.sections) done[section.id] = (values[section.id] ?? []).map((row) => deriveRow(form, section, row, done, catalogs));
  return done;
}

/** A new form: one-row sections with their row, list sections empty. */
export function emptyValues(form: IntakeForm): IntakeValues {
  return Object.fromEntries(form.sections.map((s) => [s.id, s.isList ? [] : [{}]]));
}

/**
 * The form's values with what the screen already knows: `known` is field name → value (the signed-in user's and their
 * supervisor's name and mobile). Each field named in `known` of a one-row section holds exactly that value, also over
 * one a draft holds, and is empty when the value is blank: the screen shows these fields read-only (knownFieldNames).
 */
export function fillKnownValues(form: IntakeForm, values: IntakeValues, known: Record<string, string | null | undefined>): IntakeValues {
  const filled: IntakeValues = { ...values };
  for (const section of form.sections) {
    if (section.isList) continue;
    const row = { ...(values[section.id]?.[0] ?? {}) };
    let changed = false;
    for (const field of section.fields) {
      if (!Object.hasOwn(known, field.name)) continue;
      const value = known[field.name];
      const text = isBlank(value) ? "" : String(value).trim();
      if ((row[field.name] ?? "") === text) continue;
      if (text) row[field.name] = text;
      else delete row[field.name];
      changed = true;
    }
    if (changed) filled[section.id] = [row];
  }
  return filled;
}

/** The fields fillKnownValues sets (a one-row section's field named in `known`, with a value or not): read-only. */
export function knownFieldNames(form: IntakeForm, known: Record<string, string | null | undefined> | undefined): Set<string> {
  const names = new Set<string>();
  if (!known) return names;
  for (const section of form.sections) {
    if (section.isList) continue;
    for (const field of section.fields) if (Object.hasOwn(known, field.name)) names.add(field.name);
  }
  return names;
}

// ── Checks ──────────────────────────────────────────────────────────────────────────────────────────────

/** Field id (fieldId) or section id → what is wrong with it. */
export type IntakeErrors = Record<string, string>;

export const fieldId = (sectionId: string, row: number, name: string) => `${sectionId}.${row}.${name}`;

/** A pattern message that is a translation key of the staff portal (validation_fayda_id) is not text to show. */
const readable = (message: string | undefined) => (message && /\s/.test(message) ? message : undefined);

/**
 * The date-order checks of a row the moment a date changes: for each field in `changed`, itself and the dates tied to it
 * by notBefore (its start, the end dates after it), by field name, with the message or undefined when it is right. An
 * empty date is never wrong here: required fields are only checked on Save & Next.
 */
export function dateOrderErrors(section: IntakeSection, row: IntakeRow, changed: string[]): Record<string, string | undefined> {
  const names = new Set<string>();
  for (const name of changed) {
    for (const f of section.fields) {
      if (f.kind !== "date" || !f.notBefore) continue;
      if (f.name === name || f.notBefore.field === name) names.add(f.name);
    }
  }
  const found: Record<string, string | undefined> = {};
  for (const name of names) {
    const field = section.fields.find((f) => f.name === name);
    if (!field || !field.stored || field.readOnly || !isFieldVisible(field, row) || isBlank(row[name])) found[name] = undefined;
    else found[name] = checkField(field, row);
  }
  return found;
}

function checkField(field: IntakeField, row: IntakeRow): string | undefined {
  const value = (row[field.name] ?? "").trim();
  if (!value) return isFieldRequired(field, row) ? (field.kind === "geo" ? "Choose the region, zone, woreda and kebele." : `${field.label} is required.`) : undefined;
  if (field.pattern) {
    let ok = true;
    try {
      ok = new RegExp(field.pattern).test(value);
    } catch {
      // A pattern this browser cannot read is left to the registry.
    }
    if (!ok) return readable(field.patternMessage) ?? `${field.label} is not valid.${field.placeholder ? ` ${field.placeholder}.` : ""}`;
  }
  if (field.kind === "number") {
    const n = Number(value);
    if (!Number.isFinite(n)) return `${field.label} must be a number.`;
    // Quantities, areas, counts and coordinates of the intake forms are never below zero.
    if (n < 0) return `${field.label} cannot be negative.`;
    if (field.integer && !Number.isInteger(n)) return `${field.label} must be a whole number.`;
    // oan-max-column: no more than the row's other column holds, once that holds a number (planned area ≤ land area).
    const max = field.maxColumn ? Number((row[field.maxColumn.column] ?? "").trim()) : Number.NaN;
    if (field.maxColumn && (row[field.maxColumn.column] ?? "").trim() && Number.isFinite(max) && n > max) {
      const said = field.maxColumn.message?.replaceAll("{value}", String(n)).replaceAll("{max}", String(max));
      return said ?? `${field.label} cannot be more than ${max}.`;
    }
  }
  if (field.kind === "date") {
    if (field.pastOnly && value > todayIso()) return `${field.label} cannot be in the future.`;
    if (field.minDate && value < field.minDate) return `${field.label} cannot be before ${field.minDate}.`;
    const before = field.notBefore && row[field.notBefore.field];
    if (field.notBefore && before && value < before) return field.notBefore.message ?? `${field.label} is too early.`;
  }
  if (field.name === "crop_year") {
    // Crops are reported for this year or one ahead; a date-shaped value is read by its year.
    const year = new Date().getFullYear();
    const held = /^\d{4}/.exec(value)?.[0];
    if (!held || Number(held) < year) return `${field.label} must be the current year (${year}) or a later year.`;
  }
  return undefined;
}

/**
 * A dropdown narrowed by another field (breeds of the species) that still holds a value picked before that field
 * was changed or emptied: the dropdown no longer offers it, and the registry would refuse the pair.
 */
function staleChoice(section: IntakeSection, field: IntakeField, row: IntakeRow, catalogs: IntakeCatalogs): string | undefined {
  const held = row[field.name];
  // A list that was not read rules nothing out.
  if (!field.filterBy || isBlank(held) || !listOf(field, row, catalogs)) return undefined;
  const choices = fieldChoices(section, field, { ...row, [field.name]: "" }, catalogs);
  if (choices.some((c) => c.value === held)) return undefined;
  const by = section.fields.find((f) => f.name === field.filterBy?.field)?.label ?? field.filterBy.field;
  // The other field put back to "Select …" counts as not chosen: only the values of no such attribute fit then.
  const why = isBlank(row[field.filterBy.field]) ? `cannot be kept while no ${by} is chosen` : `does not go with the ${by} chosen`;
  return `${field.label}: "${displayValue(field, held, catalogs, row)}" ${why}. Choose another from the list.`;
}

/**
 * What changing `name` to `value` does to the rest of the row: a dropdown filtered by that field (widget-filter-by) that
 * holds a value its list no longer offers is emptied, so a breed of the old species never stays beside a new one, or
 * beside no species at all. A dropdown whose list hangs under that field (the zone under the region) is emptied when it
 * changes, and so are the ones under it in turn. Returns the whole patch, the changed field included. A list not read
 * yet empties nothing.
 */
export function changeField(section: IntakeSection, row: IntakeRow, name: string, value: string, catalogs: IntakeCatalogs): IntakeRow {
  const patch: IntakeRow = { [name]: value };
  const next = { ...row, ...patch };
  if ((row[name] ?? "") !== value) {
    const changed = [name];
    for (let i = 0; i < changed.length; i++) {
      for (const field of section.fields) {
        if (field.catalog?.parentField !== changed[i] || changed.includes(field.name)) continue;
        changed.push(field.name);
        if (!isBlank(next[field.name])) patch[field.name] = next[field.name] = "";
      }
    }
  }
  // A dropdown filtered by a field that changed, and in turn one filtered by a dropdown that was emptied (a variety of the
  // crop emptied because its category changed).
  const filters = [name];
  for (let i = 0; i < filters.length; i++) {
    for (const field of section.fields) {
      const held = next[field.name];
      if (field.filterBy?.field !== filters[i] || field.name === name || isBlank(held) || !listOf(field, next, catalogs)) continue;
      const offered = fieldChoices(section, field, { ...next, [field.name]: "" }, catalogs).map((c) => c.value);
      if (field.kind === "multi") {
        const kept = multiValues(held).filter((v) => offered.includes(v));
        if (kept.length !== multiValues(held).length) patch[field.name] = next[field.name] = multiValue(kept);
      } else if (!offered.includes(held)) {
        patch[field.name] = next[field.name] = "";
        if (!filters.includes(field.name)) filters.push(field.name);
      }
    }
  }
  // A changed answer to "Is there an approved plan?" (the question of a land picker's earlier records) empties what the
  // record or the land filled in its part of the row: the row starts again from an earlier record, or from a land of the
  // Farmer Registry. The season and its dates, which the form fills from its own season, stay.
  if ((row[name] ?? "") !== value) {
    const kept = new Set(section.fields.flatMap((f) => (f.fill === "season" ? [f.name, ...(f.seasonDates ? [f.seasonDates.start, f.seasonDates.end] : [])] : [])));
    for (const picker of section.fields) {
      if (!picker.earlier || picker.earlier.question !== name) continue;
      const filled = [...picker.earlier.fill, ...section.fields.filter((f) => f.part === picker.name && (f.fill === "land" || f.fill === "registered")).map((f) => f.name)];
      for (const column of filled) if (column !== name && !kept.has(column) && !isBlank(next[column])) patch[column] = next[column] = "";
    }
  }
  const changedField = section.fields.find((f) => f.name === name);
  if (changedField?.attributeFill && (row[name] ?? "") !== value) Object.assign(patch, attributeFillPatch(changedField, next, catalogs));
  return patch;
}

/**
 * What picking a value of a dropdown with oan-crop-filter fill writes into the row: each `always` column takes the
 * value's attribute (emptied when it has none, or when nothing is picked); each `ifDefined` column only when the value
 * carries the attribute. A list not read yet writes nothing.
 */
export function attributeFillPatch(field: IntakeField, row: IntakeRow, catalogs: IntakeCatalogs): IntakeRow {
  const fill = field.attributeFill;
  const values = listOf(field, row, catalogs);
  if (!fill || !values) return {};
  const picked = catalogValue(values, row[field.name]);
  const read = (attribute: string) => {
    const raw = picked?.attributes[attribute];
    return isBlank(raw) || typeof raw === "object" ? "" : String(raw);
  };
  const patch: IntakeRow = {};
  for (const [column, attribute] of Object.entries(fill.always)) patch[column] = read(attribute);
  for (const [column, attribute] of Object.entries(fill.ifDefined)) if (read(attribute)) patch[column] = read(attribute);
  return patch;
}

/**
 * The form's own checks over worked-out values (deriveValues): per row, only the fields that show and can be typed.
 * With `offered`, a picker must hold one of the rows it offers: one it no longer does (removed from the form, or
 * holding a value the form has dropped) would be refused by the registry.
 */
export function validateIntake(form: IntakeForm, values: IntakeValues, only?: string, offered?: { catalogs: IntakeCatalogs }): IntakeErrors {
  const errors: IntakeErrors = {};
  for (const section of form.sections) {
    if (only && section.id !== only) continue;
    const rows = values[section.id] ?? [];
    if (section.isList && section.required && rows.length === 0) errors[section.id] = `${section.addTitle ?? `Add ${section.title.toLowerCase()}`}: at least one is needed.`;
    rows.forEach((row, index) => {
      for (const field of section.fields) {
        if (!field.stored || field.readOnly || !isFieldVisible(field, row)) continue;
        const held = row[field.name];
        const gone = offered && field.autofill && !isBlank(held) && !pickerChoices(form, section, field, values, offered.catalogs, row).some((c) => c.value === held);
        const wrong = checkField(field, row) ?? (gone ? `${field.label}: "${held}" cannot be used here any more. Choose another from the list.` : undefined) ?? (offered ? staleChoice(section, field, row, offered.catalogs) : undefined);
        if (wrong) errors[fieldId(section.id, index, field.name)] = wrong;
      }
    });
    if (section.sowingRegister) Object.assign(errors, sowingErrors(form, values, section, rows));
  }
  return errors;
}

/**
 * A table about the Sowing rows' lands (oan-sowing-register): a row whose land the Sowing rows no longer have with its
 * crop and cluster, and a land whose Sowing row says Pest / Disease Occurrence Yes that no row names.
 */
function sowingErrors(form: IntakeForm, values: IntakeValues, section: IntakeSection, rows: IntakeRow[]): IntakeErrors {
  const errors: IntakeErrors = {};
  const lands = sowingLands(form, values, section);
  const column = section.fields.find((f) => f.sowing === "land")?.name;
  rows.forEach((row, index) => {
    if (column && staleSowingLand(lands, section, row)) errors[fieldId(section.id, index, column)] = "The Sowing details no longer have this land with this crop and cluster; choose the land again.";
  });
  const missing = lacksIncidents(lands, section, rows);
  if (missing.length) errors[section.id] = `Pest / Disease Occurrence is Yes in the Sowing details; add at least one infestation incident for Land ID: ${missing.join(", ")}`;
  return errors;
}

/** The section an error id is on. */
export const sectionOfError = (form: IntakeForm, id: string): string | undefined => form.sections.find((s) => id === s.id || id.startsWith(`${s.id}.`))?.id;

// ── What is saved ───────────────────────────────────────────────────────────────────────────────────────

/** The place levels of the geo picker, top down, with the registry's level ids. */
export const GEO_LEVELS = [
  { key: "region", levelId: "l1" },
  { key: "zone", levelId: "l2" },
  { key: "woreda", levelId: "l3" },
  { key: "kebele", levelId: "l4" },
] as const;
export type GeoLevel = (typeof GEO_LEVELS)[number]["key"];

/** The row keys the geo picker keeps: the code picked at a level and its name. */
export const geoCodeKey = (level: GeoLevel) => `@${level}`;
export const geoNameKey = (level: GeoLevel) => `@${level}:name`;

/** The levels the signed-in user's own area fixes (useUserAreaPreset from GET /me): level → code and name. */
export type GeoPreset = Partial<Record<GeoLevel, { code: string; name: string }>>;

/**
 * The levels GET /me fixes, as the row keeps them (the #149 rule, see userAreaPreset): each locked level's code and name,
 * and the field's own value when /me gives the Kebele. Null when the row already holds exactly that. A name /me does
 * not give (a level taken from a code below it) is left out rather than stored as the code.
 */
export function lockedGeoPatch(preset: GeoPreset, row: IntakeRow, fieldName: string): IntakeRow | null {
  const locked = GEO_LEVELS.filter(({ key }) => preset[key]);
  if (!locked.length) return null;
  const nameOf = (level: GeoLevel) => {
    const area = preset[level];
    return area && area.name && area.name !== area.code ? area.name : "";
  };
  const changed = locked.some(({ key }) => row[geoCodeKey(key)] !== preset[key]?.code || (nameOf(key) && row[geoNameKey(key)] !== nameOf(key)));
  if (!changed) return null;
  const patch: IntakeRow = {};
  for (const { key } of GEO_LEVELS) {
    if (preset[key]) {
      patch[geoCodeKey(key)] = preset[key]!.code;
      patch[geoNameKey(key)] = nameOf(key);
    } else if (locked.some((l) => row[geoCodeKey(l.key)] !== preset[l.key]?.code)) {
      // A level picked under another area no longer fits: it is picked again.
      patch[geoCodeKey(key)] = "";
      patch[geoNameKey(key)] = "";
    }
  }
  patch[fieldName] = preset.kebele?.code ?? (patch[geoCodeKey("kebele")] === "" ? "" : (row[fieldName] ?? ""));
  return patch;
}

/** The place chain the registry stores beside the lowest level's id. */
function geoHierarchy(row: IntakeRow): Record<string, unknown> {
  const hierarchy = GEO_LEVELS.flatMap(({ key, levelId }) => {
    const code = row[geoCodeKey(key)];
    if (isBlank(code)) return [];
    const name = row[geoNameKey(key)];
    return [{ level: key, level_id: levelId, level_mnemonic: key, level_value_id: code, ...(isBlank(name) ? {} : { level_value_mnemonic: name }) }];
  });
  return { hierarchy, lowest_level_value_id: row[geoCodeKey("kebele")] };
}

/**
 * A Master Data dropdown's value as the registry takes it: the value's `code` from get_master_data (value_code,
 * "HEALTHY"), whatever the screen holds for it (its id, LIVESTOCK_HEALTH_STATUS_HEALTHY, when the form's valueKey is
 * value_id). A value the list does not have, or a list that was not read, is sent as it is held.
 */
function sentValue(field: IntakeField, value: string, row: IntakeRow, catalogs?: IntakeCatalogs): string {
  if (!field.catalog || !catalogs) return value;
  return catalogValue(listOf(field, row, catalogs), value)?.code ?? value;
}

function toStored(field: IntakeField, value: string, row: IntakeRow, catalogs?: IntakeCatalogs): unknown {
  if (field.kind === "number") return Number(value);
  if (field.kind === "multi") return multiValues(value).map((one) => sentValue(field, one, row, catalogs));
  if (field.catalog) return sentValue(field, value.trim(), row, catalogs);
  if (field.options) return field.options.find((o) => o.value === value)?.raw ?? value;
  return value.trim();
}

/** Read-only fields the form fills itself and saves: what a picker copies, unless it copies a worked-out age. */
function savedCopies(form: IntakeForm, section: IntakeSection): Set<string> {
  const copies = new Set<string>();
  for (const field of section.fields) {
    if (!field.autofill) continue;
    const source = form.sections.find((s) => s.id === field.autofill?.sourceSectionId);
    for (const [target, from] of Object.entries(field.autofill.fields)) {
      if (source?.fields.find((f) => f.name === from)?.kind !== "age") copies.add(target);
    }
  }
  return copies;
}

/**
 * The one row of the form's own register, as the registry takes it. The form spreads that row over several one-row
 * sections (who, by whom, where); the registry keeps it as one row and replaces it with what a save sends, so each of
 * those sections is saved with the whole row, not only its own fields.
 */
export function buildOwnRecord(form: IntakeForm, values: IntakeValues, catalogs?: IntakeCatalogs): Record<string, unknown> {
  return form.sections
    .filter((s) => !s.isList && s.registerId === form.registerId)
    .reduce<Record<string, unknown>>((row, s) => ({ ...row, ...(buildSectionRecords(form, s, values[s.id] ?? [], undefined, catalogs)[0] ?? {}) }), {});
}

/**
 * The rows of a section as the registry takes them (section_payload), from worked-out values: stored fields that show
 * and hold something, typed as the widget says. An age is the registry's to work out and is not sent. A row of a
 * section on another register is linked to the form's own register row.
 */
export function buildSectionRecords(form: IntakeForm, section: IntakeSection, rows: IntakeRow[], subjectRecordId?: string, catalogs?: IntakeCatalogs): Record<string, unknown>[] {
  const copies = savedCopies(form, section);
  const linked = section.registerId !== form.registerId;
  return rows.flatMap((row) => {
    const record: Record<string, unknown> = {};
    for (const field of section.fields) {
      const value = row[field.name];
      if (!field.stored || field.kind === "age" || isBlank(value) || !isFieldVisible(field, row)) continue;
      // A read-only field is saved when the form fills it: a picker's copy, or an oan-fill column (the plot picked).
      if (field.readOnly && !copies.has(field.name) && !field.fill) continue;
      if (field.geo) {
        record[field.geo.value] = value;
        if (field.geo.hierarchy) record[field.geo.hierarchy] = geoHierarchy(row);
      } else {
        record[field.name] = toStored(field, value, row, catalogs);
      }
    }
    if (!Object.keys(record).length) return [];
    return [linked && subjectRecordId ? { ...record, link_internal_record_id: subjectRecordId } : record];
  });
}
