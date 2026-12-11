import { attributeText, catalogValue, type CatalogValue, type IntakeCatalogs } from "./catalogs";
import type { IntakeCondition, IntakeField, IntakeForm, IntakeSection } from "./form";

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
const list = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : [String(value)]);
/**
 * How a value is compared with the one another list names it by. Master Data spells the same value differently
 * from list to list (a species is "Goat" in the species list and "GOATS" on a vaccine), so letter case and a
 * plural "s" do not count.
 */
const sameAs = (value: string): string => value.trim().toLowerCase().replace(/s$/, "");

/** Whether a rule's condition holds for a row; undefined for an operator the screen does not know, so the rule is ignored. */
export function conditionHolds(condition: IntakeCondition, row: IntakeRow): boolean | undefined {
  const value = row[condition.field];
  const held = isBlank(value) ? "" : String(value);
  switch (condition.operator) {
    case "empty": return held === "";
    case "notEmpty": return held !== "";
    case "equals": return held === String(condition.value);
    case "notEquals": return held !== String(condition.value);
    case "contains": return held.includes(String(condition.value));
    case "in": return list(condition.value).includes(held);
    case "notIn": return !list(condition.value).includes(held);
    default: return undefined;
  }
}

const ruleHolds = (field: IntakeField, action: string, row: IntakeRow) =>
  field.rules.filter((r) => r.action === action).map((r) => conditionHolds(r.condition, row)).filter((held): held is boolean => held !== undefined);

/** A field shows unless a hide rule holds or one of its show rules does not. */
export function isFieldVisible(field: IntakeField, row: IntakeRow): boolean {
  if (field.hidden) return false;
  if (ruleHolds(field, "hide", row).some(Boolean)) return false;
  return ruleHolds(field, "show", row).every(Boolean);
}

/** Required by the widget itself, or by a require rule that holds for this row. A read-only field is never asked for. */
export function isFieldRequired(field: IntakeField, row: IntakeRow): boolean {
  return !field.readOnly && (field.required || ruleHolds(field, "require", row).some(Boolean));
}

const storedValue = (field: IntakeField, value: CatalogValue): string =>
  field.catalog?.valueKey === "value_code" ? value.code : field.catalog?.valueKey === "value_display" ? value.name : value.id;

/** The catalog value a field of the row holds, when that field is a dropdown. */
function pickedValue(section: IntakeSection, name: string, row: IntakeRow, catalogs: IntakeCatalogs, listId?: string): CatalogValue | undefined {
  const attribute = listId ?? section.fields.find((f) => f.name === name)?.catalog?.attribute;
  return attribute ? catalogValue(catalogs[attribute], row[name]) : undefined;
}

/**
 * What a dropdown offers for this row: the form's fixed options, or the Master Data list after the form's own
 * narrowing: hide-values, filter-by (breeds of the species picked) and options-by (sexes by species). A narrowing the
 * list carries no data for changes nothing, and one that would leave no value is dropped: an empty dropdown helps
 * nobody, and the registry still checks the value on save. The row's current value is always kept.
 */
export function fieldChoices(section: IntakeSection, field: IntakeField, row: IntakeRow, catalogs: IntakeCatalogs): IntakeChoice[] {
  if (field.options) return field.options.map((o) => ({ value: o.value, label: o.label }));
  if (!field.catalog) return [];
  const all = catalogs[field.catalog.attribute] ?? [];
  let values = all.filter((v) => !field.hideValues.includes(v.id) && !field.hideValues.includes(v.code));

  const by = field.filterBy;
  if (by && !isBlank(row[by.field])) {
    const picked = pickedValue(section, by.field, row, catalogs);
    const keys = (picked ? [picked.id, picked.code, picked.name] : [String(row[by.field])]).map(sameAs);
    const attributeOf = (v: CatalogValue) => v.attributes[by.attribute] ?? v.parent;
    if (values.some((v) => !isBlank(attributeOf(v)))) {
      const narrowed = values.filter((v) => (isBlank(attributeOf(v)) ? by.fallback === "unattributed" : list(attributeOf(v)).some((a) => keys.includes(sameAs(a)))));
      if (narrowed.length) values = narrowed;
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
  const current = row[field.name];
  if (isBlank(current) || choices.some((c) => c.value === current)) return choices;
  return [{ value: current, label: catalogValue(all, current)?.name ?? current }, ...choices];
}

/** What a stored value reads as: the list's name for it, the fixed option's label, else the value itself. */
export function displayValue(field: IntakeField, value: string | undefined, catalogs: IntakeCatalogs): string {
  if (isBlank(value)) return "";
  if (field.options) return field.options.find((o) => o.value === value)?.label ?? String(value);
  if (field.catalog) return catalogValue(catalogs[field.catalog.attribute], value)?.name ?? String(value);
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
    const list = catalogs[section.fields.find((f) => f.name === target)?.catalog?.attribute ?? ""];
    return !list || isBlank(source[from]) || !!catalogValue(list, source[from]);
  });
}

/**
 * What a picker offers: the rows of its source section entered in this form, once each, leaving out the rows its
 * filter excludes and the ones holding a value the form no longer lists. Each is named by its identifier, with what the
 * picker copies from it.
 */
export function pickerChoices(form: IntakeForm, section: IntakeSection, picker: IntakeField, values: IntakeValues, catalogs: IntakeCatalogs): IntakeChoice[] {
  if (!picker.autofill) return [];
  const { sourceSectionId, matchField, fields } = picker.autofill;
  const source = form.sections.find((s) => s.id === sourceSectionId);
  const seen = new Set<string>();
  return (values[sourceSectionId] ?? []).flatMap((row) => {
    const key = sourceKey(source, row, matchField);
    if (!key || seen.has(key) || picker.optionFilter.some((c) => conditionHolds(c, row) === false) || !pickerAccepts(section, picker, row, catalogs)) return [];
    seen.add(key);
    const about = Object.values(fields).flatMap((name) => {
      const from = source?.fields.find((f) => f.name === name);
      const shown = from ? displayValue(from, row[name], catalogs) : (row[name] ?? "");
      return shown ? [shown] : [];
    });
    return [{ value: key, label: [key, ...about].join(" · ") }];
  });
}

function deriveRow(form: IntakeForm, section: IntakeSection, row: IntakeRow, done: IntakeValues, catalogs: IntakeCatalogs): IntakeRow {
  const next = { ...row };
  for (const field of section.fields) {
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
 * The form's values with what the screen already knows put into the fields still empty: `known` is field name → value
 * (the signed-in user's name for the surveyor's name). Only the one-row sections are filled; a value already there, from
 * a draft, is kept.
 */
export function fillKnownValues(form: IntakeForm, values: IntakeValues, known: Record<string, string | null | undefined>): IntakeValues {
  const filled: IntakeValues = { ...values };
  for (const section of form.sections) {
    if (section.isList) continue;
    const row = { ...(values[section.id]?.[0] ?? {}) };
    let changed = false;
    for (const field of section.fields) {
      const value = known[field.name];
      if (isBlank(value) || !isBlank(row[field.name])) continue;
      row[field.name] = String(value).trim();
      changed = true;
    }
    if (changed) filled[section.id] = [row];
  }
  return filled;
}

// ── Checks ──────────────────────────────────────────────────────────────────────────────────────────────

/** Field id (fieldId) or section id → what is wrong with it. */
export type IntakeErrors = Record<string, string>;

export const fieldId = (sectionId: string, row: number, name: string) => `${sectionId}.${row}.${name}`;

/** A pattern message that is a translation key of the staff portal (validation_fayda_id) is not text to show. */
const readable = (message: string | undefined) => (message && /\s/.test(message) ? message : undefined);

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
    if (field.integer && !Number.isInteger(n)) return `${field.label} must be a whole number.`;
  }
  if (field.kind === "date") {
    if (field.pastOnly && value > todayIso()) return `${field.label} cannot be in the future.`;
    if (field.minDate && value < field.minDate) return `${field.label} cannot be before ${field.minDate}.`;
    const before = field.notBefore && row[field.notBefore.field];
    if (field.notBefore && before && value < before) return field.notBefore.message ?? `${field.label} is too early.`;
  }
  return undefined;
}

/**
 * A dropdown narrowed by another field (breeds of the species) that still holds a value picked before that field
 * was changed: the dropdown no longer offers it, and the registry would refuse the pair.
 */
function staleChoice(section: IntakeSection, field: IntakeField, row: IntakeRow, catalogs: IntakeCatalogs): string | undefined {
  const held = row[field.name];
  if (!field.filterBy || isBlank(held) || isBlank(row[field.filterBy.field])) return undefined;
  const choices = fieldChoices(section, field, { ...row, [field.name]: "" }, catalogs);
  if (!choices.length || choices.some((c) => c.value === held)) return undefined;
  const by = section.fields.find((f) => f.name === field.filterBy?.field)?.label ?? field.filterBy.field;
  return `${field.label}: "${displayValue(field, held, catalogs)}" does not go with the ${by} chosen. Choose another from the list.`;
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
        const gone = offered && field.autofill && !isBlank(held) && !pickerChoices(form, section, field, values, offered.catalogs).some((c) => c.value === held);
        const wrong = checkField(field, row) ?? (gone ? `${field.label}: "${held}" cannot be used here any more. Choose another from the list.` : undefined) ?? (offered ? staleChoice(section, field, row, offered.catalogs) : undefined);
        if (wrong) errors[fieldId(section.id, index, field.name)] = wrong;
      }
    });
  }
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

function toStored(field: IntakeField, value: string): unknown {
  if (field.kind === "number") return Number(value);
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
export function buildOwnRecord(form: IntakeForm, values: IntakeValues): Record<string, unknown> {
  return form.sections
    .filter((s) => !s.isList && s.registerId === form.registerId)
    .reduce<Record<string, unknown>>((row, s) => ({ ...row, ...(buildSectionRecords(form, s, values[s.id] ?? [])[0] ?? {}) }), {});
}

/**
 * The rows of a section as the registry takes them (section_payload), from worked-out values: stored fields that show
 * and hold something, typed as the widget says. An age is the registry's to work out and is not sent. A row of a
 * section on another register is linked to the form's own register row.
 */
export function buildSectionRecords(form: IntakeForm, section: IntakeSection, rows: IntakeRow[], subjectRecordId?: string): Record<string, unknown>[] {
  const copies = savedCopies(form, section);
  const linked = section.registerId !== form.registerId;
  return rows.flatMap((row) => {
    const record: Record<string, unknown> = {};
    for (const field of section.fields) {
      const value = row[field.name];
      if (!field.stored || field.kind === "age" || isBlank(value) || !isFieldVisible(field, row)) continue;
      if (field.readOnly && !copies.has(field.name)) continue;
      if (field.geo) {
        record[field.geo.value] = value;
        if (field.geo.hierarchy) record[field.geo.hierarchy] = geoHierarchy(row);
      } else {
        record[field.name] = toStored(field, value);
      }
    }
    if (!Object.keys(record).length) return [];
    return [linked && subjectRecordId ? { ...record, link_internal_record_id: subjectRecordId } : record];
  });
}
