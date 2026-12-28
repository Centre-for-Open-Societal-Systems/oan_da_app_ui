import { fetchSectionRecords, searchRegistryIntake, type ApiIntakeRecord } from "./api";
import type { EarlierPick, IntakeField, IntakeForm, IntakeSection } from "./form";
import { isBlank, type IntakeRow, type IntakeValues } from "./rules";

// A row that starts from the farmer's earlier record of the survey: a cultivation from the plan approved for the season,
// a sowing from the land's cultivation or plan, a cluster from its approved cluster plan (see EarlierPick). The records
// are read back from the registry:
//   1. GET /registry_intake_form/search: the farmer's records of the form's register (by Farmer ID or FAN);
//   2. per record, its own row: kept when it is the farmer's, of the crop year and season asked, and active;
//   3. per record kept, its rows of each stage's register (the cluster register for the cluster part of a row).
// Each picker then reads those rows its own way (earlierRecords): a cluster part takes the rows' cluster columns.

/** A stage's registers in the registry, by stage name: its table rows, and its cluster table when it has one. */
export type EarlierStageRegisters = Record<string, { rows: string; cluster?: string }>;

/** What a picker's earlier records are read for: who the farmer is, the crop year and season, and the stages' registers. */
export interface PlanQuery {
  /** The farmer's id, by kind: the Farmer ID when the form holds one, else the FAN. */
  farmer: { field: string; value: string };
  year: string;
  season: string;
  /** In the stages' order: the first stage's record of a land and crop is the one kept. */
  registers: { stage: string; register: string }[];
}

/** One row read for a query, with the stage it is of. */
export interface StageRow {
  stage: string;
  row: Record<string, unknown>;
}

/** One earlier record a picker offers: `row` is the stage's row as the picker's part reads it (cluster columns unprefixed). */
export interface EarlierRecord {
  key: string;
  stage: string;
  /** The land's id, as the row holds it. */
  land: string;
  /** The crop, the way crops are compared (FIELD_PEA for crop_field_pea); "" in a part without a crop. */
  crop: string;
  row: Record<string, unknown>;
}

const textOf = (value: unknown): string => (value === null || value === undefined || typeof value === "object" ? "" : String(value).trim());
const same = (a: unknown, b: unknown) => textOf(a).replace(/\s+/g, "").toUpperCase() === textOf(b).replace(/\s+/g, "").toUpperCase();

/** A field of a registry row: its own key, else its display_fields entry. */
export function recordField(row: ApiIntakeRecord | Record<string, unknown>, name: string): string {
  const own = textOf(row[name]);
  if (own) return own;
  const shown = Array.isArray(row.display_fields) ? (row.display_fields as { field_name?: string; value?: unknown }[]).find((f) => f?.field_name === name) : undefined;
  return textOf(shown?.value);
}

const active = (row: Record<string, unknown>) => ["", "ACTIVE"].includes(recordField(row, "record_status").toUpperCase());

/** A crop as crops are compared: crop_field_pea, Field Pea and FIELD_PEA are the same. */
export const cropKey = (value: unknown) =>
  textOf(value)
    .toUpperCase()
    .replace(/[\s_]+/g, "_")
    .replace(/^CROP_/, "")
    .replace(/^COMMODITY_/, "");

/** The value of a Yes / No question that stands for Yes: the option stored as true. */
export function yesValue(field: IntakeField | undefined): string {
  return field?.options?.find((o) => o.raw === true)?.value ?? "true";
}

/** The value of a Yes / No question that stands for No: the option stored as false. */
export function noValue(field: IntakeField | undefined): string {
  return field?.options?.find((o) => o.raw === false)?.value ?? "false";
}

/** The question a picker's earlier records hang on, in its section. */
export const planQuestion = (section: IntakeSection, picker: IntakeField): IntakeField | undefined => section.fields.find((f) => f.name === picker.earlier?.question);

const answers = (section: IntakeSection, picker: IntakeField, row: IntakeRow, yes: boolean): boolean => {
  const name = picker.earlier?.question;
  if (!name || isBlank(row[name])) return false;
  const question = planQuestion(section, picker);
  return row[name] === (yes ? yesValue(question) : noValue(question));
};

/** Whether the row answers Yes to the picker's question: the row then starts from an earlier record. */
export const wantsPlan = (section: IntakeSection, picker: IntakeField, row: IntakeRow): boolean => answers(section, picker, row, true);

/** Whether the row answers No to the picker's question: its land is one of the Farmer Registry. */
export const refusesPlan = (section: IntakeSection, picker: IntakeField, row: IntakeRow): boolean => answers(section, picker, row, false);

/** A field of the form's one-row sections. */
function ownValue(form: IntakeForm, values: IntakeValues, name: string): string {
  for (const section of form.sections) {
    if (section.isList || !section.fields.some((f) => f.name === name)) continue;
    const held = values[section.id]?.[0]?.[name];
    if (!isBlank(held)) return String(held).trim();
  }
  return "";
}

/** The registers a picker's records are read from, in its stages' order: those this survey knows. */
export function stageRegisters(pick: EarlierPick, stages: EarlierStageRegisters): PlanQuery["registers"] {
  return pick.stages.flatMap((stage) => {
    const known = stages[stage];
    const register = known && (pick.clustered ? (known.cluster ?? known.rows) : known.rows);
    return register ? [{ stage, register }] : [];
  });
}

/**
 * What a picker's earlier records are read for, from the form's one-row sections and the picker's stages; undefined
 * while the farmer, the crop year or the season is not there, or no stage has a known register.
 */
export function planQuery(form: IntakeForm, values: IntakeValues, _section: IntakeSection, picker: IntakeField, stages: EarlierStageRegisters): PlanQuery | undefined {
  const pick = picker.earlier;
  if (!pick) return undefined;
  const farmerId = ownValue(form, values, pick.farmer);
  const fan = pick.fan ? ownValue(form, values, pick.fan) : "";
  const farmer = farmerId ? { field: pick.farmer, value: farmerId } : fan && pick.fan ? { field: pick.fan, value: fan } : undefined;
  const year = ownValue(form, values, pick.year);
  const season = ownValue(form, values, pick.season);
  const registers = stageRegisters(pick, stages);
  if (!farmer || !year || !season || !registers.length) return undefined;
  return { farmer, year, season, registers };
}

/** What a query is kept under: one read per farmer, year, season and registers. */
export const planKey = (q: PlanQuery) => [q.farmer.field, q.farmer.value.toUpperCase(), q.year, q.season, ...q.registers.map((r) => `${r.stage}:${r.register}`)].join("|");

/** The farmer's rows of the query's registers, read from the registry: see the steps above. Only active rows. */
export async function loadPlans(formName: string, registerId: string, q: PlanQuery): Promise<StageRow[]> {
  const found = await searchRegistryIntake(formName, q.farmer.value);
  const records = found.filter((r) => r.internal_record_id && (!recordField(r, q.farmer.field) || same(recordField(r, q.farmer.field), q.farmer.value)));
  const kept = await Promise.all(
    records.map(async (record) => {
      const [own] = await fetchSectionRecords(formName, record.internal_record_id, registerId);
      return own && same(recordField(own, q.farmer.field), q.farmer.value) && same(recordField(own, "crop_year"), q.year) && same(recordField(own, "production_season"), q.season) && active(own) ? record.internal_record_id : null;
    }),
  );
  const ids = kept.filter((id): id is string => !!id);
  const read = await Promise.all(q.registers.map(async ({ stage, register }) => (await Promise.all(ids.map((id) => fetchSectionRecords(formName, id, register)))).flat().map((row) => ({ stage, row }))));
  return read.flat().filter(({ row }) => active(row));
}

const approvedAt = (row: Record<string, unknown>) => recordField(row, "last_approved_at") || recordField(row, "created_at");

/**
 * A stage row as a picker's part reads it, or null when it is not of that part. A row of the part without a prefix is
 * one with no cluster status or an INDEPENDENT one; a cluster part takes a row with no status or a CLUSTERED one, and
 * reads its cluster columns without the prefix (cluster_land_id as land_id).
 */
function partRow(row: Record<string, unknown>, pick: EarlierPick): Record<string, unknown> | null {
  const status = recordField(row, "cluster_status").toUpperCase();
  if (!pick.prefix) return status && !status.includes("INDEPENDENT") ? null : row;
  if (status && !status.includes("CLUSTERED")) return null;
  const unprefixed = Object.entries(row).filter(([key, value]) => key.startsWith(pick.prefix) && textOf(value));
  return { ...row, ...Object.fromEntries(unprefixed.map(([key, value]) => [key.slice(pick.prefix.length), value])) };
}

/**
 * The earlier records a picker offers from the rows read: those of its part that name their land (and their crop,
 * where the part has one). A land and crop of a later stage hides the same land and crop of an earlier one (the
 * cultivation of a plan, not the plan). Last approved first.
 */
export function earlierRecords(rows: StageRow[], pick: EarlierPick): EarlierRecord[] {
  const found: EarlierRecord[] = [];
  for (const stage of pick.stages) {
    const seen = new Set(found.map((r) => `${r.land.toUpperCase()} ${r.crop}`));
    const mine = rows
      .filter((r) => r.stage === stage)
      .flatMap(({ row }, i): EarlierRecord[] => {
        const read = partRow(row, pick);
        const land = read ? recordField(read, "land_id") : "";
        const crop = pick.crop && read ? cropKey(recordField(read, "commodity")) : "";
        if (!read || !land || (pick.crop && !crop)) return [];
        return [{ key: `${stage}:${recordField(row, "internal_record_id") || i}`, stage, land, crop, row: read }];
      })
      .filter((r) => !seen.has(`${r.land.toUpperCase()} ${r.crop}`));
    found.push(...mine);
  }
  return found.sort((a, b) => approvedAt(b.row).localeCompare(approvedAt(a.row)));
}

/** The value a record has for a column of the picker's part: its own, else the one without the part's prefix. */
const recordValue = (pick: EarlierPick, rec: EarlierRecord, column: string) => textOf(rec.row[column]) || (pick.prefix && column.startsWith(pick.prefix) ? textOf(rec.row[column.slice(pick.prefix.length)]) : "");

/**
 * What picking an earlier record writes into the row: each `fill` column the record holds, the others emptied; the
 * picker takes the record's land. With no record, every one of them is emptied.
 */
export function planPatch(picker: IntakeField, rec: EarlierRecord | null): IntakeRow {
  const pick = picker.earlier;
  const patch: IntakeRow = {};
  if (!pick) return patch;
  for (const name of pick.fill) patch[name] = rec ? recordValue(pick, rec, name) : "";
  // "Is plot registered?": what the plan says, else registered (Yes), as the registry's own portal shows a plan's plot.
  if (rec && pick.registered && !pick.clusterPlan && !patch[pick.registered]) patch[pick.registered] = pick.registeredValue ?? "";
  patch[picker.name] = rec?.land ?? "";
  return patch;
}

/**
 * The columns of a row that answers Yes to "Is there an approved plan?" and holds a plan's land: what the plan filled
 * (its fill columns, the land's columns, whether the plot is registered, the season's dates), what the crop fills
 * (oan-crop-filter) and the crop category the plan's crop is of, shown read-only as the registry's own portal does. Only those that hold a value: one the plan left
 * empty can still be filled in. The land picker and the crop stay open, to pick another plan.
 */
export function planLockedColumns(section: IntakeSection, row: IntakeRow): Set<string> {
  const locked = new Set<string>();
  for (const picker of section.fields) {
    const pick = picker.earlier;
    if (!pick?.question || pick.clusterPlan || isBlank(row[picker.name]) || !wantsPlan(section, picker, row)) continue;
    const crop = pick.crop ? section.fields.find((f) => f.name === pick.crop) : undefined;
    // The crop category (the column the crop list is filtered by) is the plan's crop's, once the crop is there.
    const category = crop?.filterBy && !isBlank(row[crop.name]) ? [crop.filterBy.field] : [];
    const names = [...pick.fill, ...pick.land, ...(pick.registered ? [pick.registered] : []), ...Object.keys(crop?.attributeFill?.always ?? {}), ...category];
    for (const name of [...names]) {
      const dates = section.fields.find((f) => f.name === name)?.seasonDates;
      if (dates) names.push(dates.start, dates.end);
    }
    for (const name of names) if (name !== picker.name && name !== pick.crop && !isBlank(row[name])) locked.add(name);
  }
  return locked;
}

/** The record a picker's row holds: the one of its land (and crop) with the most of its filled columns alike. */
export function heldPlan(records: EarlierRecord[], picker: IntakeField, row: IntakeRow): EarlierRecord | undefined {
  const pick = picker.earlier;
  const land = row[picker.name];
  if (!pick || isBlank(land)) return undefined;
  const crop = pick.crop ? cropKey(row[pick.crop]) : "";
  const alike = (rec: EarlierRecord) => pick.fill.filter((name) => recordValue(pick, rec, name) && recordValue(pick, rec, name) === (row[name] ?? "")).length;
  return records.filter((rec) => same(rec.land, land) && (!crop || rec.crop === crop)).sort((a, b) => alike(b) - alike(a))[0];
}

/**
 * The record a row that answered No has all the same: its land and crop are of an earlier record (the user is to be
 * told, and may take it). None while the land or the crop is not there.
 */
export function overlookedPlan(records: EarlierRecord[], picker: IntakeField, row: IntakeRow): EarlierRecord | undefined {
  const pick = picker.earlier;
  const land = row[picker.name];
  const crop = pick?.crop ? cropKey(row[pick.crop]) : "";
  if (!pick || isBlank(land) || (pick.crop && !crop)) return undefined;
  return records.find((rec) => same(rec.land, land) && rec.crop === crop);
}

/**
 * The approved cluster plans of a land (oan-cluster-plan): the records of the land picked. `land` may be several ids of
 * the one land (its record id, and its Land ID as people know it): a plan names it by either.
 */
export function clusterPlansOf(records: EarlierRecord[], land: string | (string | undefined)[] | undefined): EarlierRecord[] {
  const ids = (Array.isArray(land) ? land : [land]).filter((id): id is string => !isBlank(id));
  return ids.length ? records.filter((rec) => ids.some((id) => same(rec.land, id))) : [];
}

/** Columns a cluster plan always writes, whatever the row holds: which cluster it is, and its season's dates. */
const CLUSTER_PLAN_OWN = ["cluster_id", "start_gc", "end_gc"];

/**
 * What a cluster plan writes into the row (oan-cluster-plan): each earlier column the plan holds, where the row holds
 * nothing, or still what the plan picked before (`before`) wrote; the cluster's id and dates whatever the row holds.
 */
export function clusterPlanPatch(picker: IntakeField, rec: EarlierRecord, row: IntakeRow, before?: EarlierRecord): IntakeRow {
  const pick = picker.earlier;
  const patch: IntakeRow = {};
  if (!pick) return patch;
  for (const name of pick.earlierColumns) {
    const value = recordValue(pick, rec, name);
    const held = row[name] ?? "";
    if (value && (CLUSTER_PLAN_OWN.includes(name) || isBlank(held) || (before && recordValue(pick, before, name) === held))) patch[name] = value;
  }
  return patch;
}

/** The cluster plan a row holds: the one of its land with the row's cluster id. */
export const heldClusterPlan = (records: EarlierRecord[], picker: IntakeField, row: IntakeRow): EarlierRecord | undefined =>
  clusterPlansOf(records, row[picker.name]).find((rec) => !isBlank(row.cluster_id) && same(recordField(rec.row, "cluster_id"), row.cluster_id));

/** How a cluster plan is told apart: "Adi Hageray cluster · CL-12". */
export const clusterPlanLabel = (rec: EarlierRecord): string => [recordField(rec.row, "cluster_name") || recordField(rec.row, "reference"), recordField(rec.row, "cluster_id")].filter(Boolean).join(" · ") || rec.land;
