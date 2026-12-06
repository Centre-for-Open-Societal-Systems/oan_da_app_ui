import { fetchRegistrySectionRecords, searchRegistryRegister } from "./api";
import type { IntakeForm } from "./form";
import { GEO_LEVELS, geoCodeKey, geoNameKey, isBlank, type IntakeRow, type IntakeValues } from "./rules";

// What a registry already holds about the subject of a form (a farmer), read into what the form can start from.
// Everything is matched through the live form: a register row belongs to the section on its register, and a value goes
// to the field of the same name. No field or section of a particular registry is named here.
//
// The rows are those a registry read gives: `kind: "record"` is a row of a register (register_id, internal_record_id,
// link_internal_record_id on rows that hang off the form's own register row, then the register's columns);
// `kind: "submission"` is an intake with its rows under `sections`.

export type RegistryRecord = Record<string, unknown>;

export interface SubjectRecords {
  /** Rows of the form's own register (the subject's approved records). */
  records: number;
  submissions: number;
  /** The newest row to start a new form from: of the form's own register, else of the newest submission. */
  latest: RegistryRecord | null;
  /** Section id → the subject's rows already on the register of that list section, for the form's pickers. */
  registered: IntakeValues;
}

const isRecord = (value: unknown): value is RegistryRecord => typeof value === "object" && value !== null && !Array.isArray(value);
const records = (value: unknown): RegistryRecord[] => (Array.isArray(value) ? value.filter(isRecord) : []);
const text = (value: unknown): string => (typeof value === "string" ? value : typeof value === "number" || typeof value === "boolean" ? String(value) : "");
const when = (row: RegistryRecord): string => text(row.last_approved_at) || text(row.last_updated_at) || text(row.created_at) || text(row.first_created_at);
const newestFirst = (rows: RegistryRecord[]) => [...rows].sort((a, b) => when(b).localeCompare(when(a)));

/** A register row as the form holds one: its plain values as text. */
const asRow = (row: RegistryRecord): IntakeRow => Object.fromEntries(Object.entries(row).flatMap(([key, value]) => (text(value) ? [[key, text(value)]] : [])));

/** The subject's rows, sorted out by the live form's registers. */
export function readSubjectRecords(form: IntakeForm, rows: RegistryRecord[]): SubjectRecords {
  const registerRows = rows.filter((r) => r.kind === "record");
  const submissions = rows.filter((r) => r.kind === "submission");
  const own = newestFirst(registerRows.filter((r) => r.register_id === form.registerId));

  // A submission keeps the form's own register row spread over its one-row sections: later sections add to earlier ones.
  const fromSubmission = (submission: RegistryRecord | undefined): RegistryRecord | null => {
    if (!submission) return null;
    const ownSections = new Set(form.sections.filter((s) => !s.isList && s.registerId === form.registerId).map((s) => s.id));
    const merged = records(submission.sections)
      .filter((s) => ownSections.has(text(s.section_id)))
      .reduce<RegistryRecord>((all, s) => ({ ...all, ...(records(s.records)[0] ?? {}) }), {});
    return Object.keys(merged).length ? merged : null;
  };

  const registered: IntakeValues = {};
  for (const section of form.sections) {
    if (!section.isList) continue;
    const found = registerRows.filter((r) => r.register_id === section.registerId).map(asRow);
    if (found.length) registered[section.id] = found;
  }
  return { records: own.length, submissions: submissions.length, latest: own[0] ?? fromSubmission(newestFirst(submissions)[0]), registered };
}

/** A subject with more records than this on the register is read up to here: a form starts from the newest of them. */
const MAX_RECORDS = 20;

/** Whether a search hit says it is the subject's: by its name or its display field; undefined when it does not say. */
function hitNames(hit: RegistryRecord, field: string, id: string): boolean | undefined {
  if (text(hit.record_name) === id) return true;
  const shown = records(hit.display_fields).find((f) => f.field_name === field);
  return shown ? text(shown.value) === id : undefined;
}

/**
 * What the registry holds about a subject, read through the form's own routes: the form's register is searched for the
 * id, and each record found is read back with its own row and its rows on the registers the form's pickers offer. The
 * search is a text search, so a record counts only when its own row holds the id in `field`, the form field that names
 * the subject. The rows come back the way readSubjectRecords takes them.
 */
export async function loadSubjectRecords(formName: string, form: IntakeForm, field: string, id: string): Promise<RegistryRecord[]> {
  const hits = (await searchRegistryRegister(formName, id)).filter((hit) => hitNames(hit, field, id) !== false);
  const subjects = [...new Set(hits.map((hit) => text(hit.internal_record_id)).filter(Boolean))].slice(0, MAX_RECORDS);
  const offered = new Set(form.sections.flatMap((s) => s.fields.flatMap((f) => (f.autofill ? [f.autofill.sourceSectionId] : []))));
  const registers = [...new Set(form.sections.filter((s) => offered.has(s.id) && s.registerId !== form.registerId).map((s) => s.registerId))];
  const read = async (subject: string, register: string): Promise<RegistryRecord[]> =>
    (await fetchRegistrySectionRecords(formName, subject, register)).filter(isRecord).map((row) => ({ ...row, kind: "record", register_id: register }));

  const found = await Promise.all(
    subjects.map(async (subject) => {
      const own = await read(subject, form.registerId);
      if (!own.some((row) => text(row[field]) === id)) return [];
      return [...own, ...(await Promise.all(registers.map((register) => read(subject, register)))).flat()];
    }),
  );
  return found.flat();
}

/** The place a row holds, as the geo picker keeps it: the code and name picked at each level. */
function geoKeys(chain: unknown): IntakeRow {
  const levels = isRecord(chain) ? records(chain.hierarchy) : [];
  const keys: IntakeRow = {};
  for (const { key } of GEO_LEVELS) {
    const level = levels.find((l) => l.level === key);
    if (!level || isBlank(level.level_value_id)) continue;
    keys[geoCodeKey(key)] = text(level.level_value_id);
    if (!isBlank(level.level_value_mnemonic)) keys[geoNameKey(key)] = text(level.level_value_mnemonic);
  }
  return keys;
}

/**
 * What a new form starts from: each one-row section of the form's own register takes, field by field, the value the
 * subject's newest row holds under the same name. Read-only fields and fields the row does not have stay empty, and a
 * place is taken with its whole chain or not at all. List sections start empty: their rows are new entries.
 */
export function prefillValues(form: IntakeForm, latest: RegistryRecord | null): IntakeValues {
  const values: IntakeValues = {};
  if (!latest) return values;
  for (const section of form.sections) {
    if (section.isList || section.registerId !== form.registerId) continue;
    const row: IntakeRow = {};
    for (const field of section.fields) {
      if (!field.stored || field.readOnly || field.kind === "age") continue;
      if (field.geo) {
        const place = geoKeys(field.geo.hierarchy ? latest[field.geo.hierarchy] : undefined);
        const lowest = place[geoCodeKey(GEO_LEVELS[GEO_LEVELS.length - 1].key)];
        if (lowest) Object.assign(row, place, { [field.name]: lowest });
        continue;
      }
      const value = text(latest[field.name]);
      if (value) row[field.name] = value;
    }
    values[section.id] = [row];
  }
  return values;
}
