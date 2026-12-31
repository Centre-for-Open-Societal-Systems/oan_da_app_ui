// A registry intake form as the staff host renders it (render_intake_form): tabs → sections → section_ui_schema panels →
// widgets. A list section is one dialog-table whose columns are its fields. readIntakeForm turns that payload into the
// sections and fields the screen draws; nothing about a particular registry is written here.

export type IntakeFieldKind = "text" | "number" | "date" | "select" | "multi" | "radio" | "animal" | "age" | "geo" | "point";

export interface IntakeCondition {
  field: string;
  /** equals, notEquals, empty, notEmpty, contains, in, notIn. A rule with another operator is ignored. */
  operator: string;
  value?: unknown;
  /** The condition applies only while `when` holds for the row being filled in (e.g. females only for a BIRTH event). */
  when?: IntakeCondition;
}

export interface IntakeRule {
  action: "show" | "hide" | "require";
  condition: IntakeCondition;
}

/** A fixed option of the form itself (a Yes / No radio). `raw` is what the registry stores. */
export interface IntakeOption {
  value: string;
  label: string;
  raw: unknown;
}

export interface IntakeField {
  name: string;
  label: string;
  kind: IntakeFieldKind;
  /** The widget has a data path: its value is saved with the row. A column without one only feeds rules. */
  stored: boolean;
  required: boolean;
  readOnly: boolean;
  /** A column the form keeps off the screen (column-visible-in-table: false). */
  hidden: boolean;
  integer: boolean;
  placeholder?: string;
  pattern?: string;
  patternMessage?: string;
  rules: IntakeRule[];
  /**
   * The Master Data list behind a dropdown: `attribute` names it, `params` are what GET /get_master_data is asked. With
   * `parentField` the list is the one under the value that field of the row holds (the zones of the region picked).
   */
  catalog?: { attribute: string; valueKey: string; params: ListParams; parentField?: string };
  options?: IntakeOption[];
  /** Values of the list the form never offers. */
  hideValues: string[];
  /**
   * Only the values whose `attribute` is what the row's `field` holds (breeds of the species picked). `alternatives` are
   * other attribute names tried in turn. `lenient` (oan-crop-filter, oan-variety-of): every value while `field` is
   * empty (fallback "all"), and no filtering at all when no value of the list carries any of the attributes.
   */
  filterBy?: { field: string; attribute: string; fallback?: string; alternatives?: string[]; lenient?: boolean };
  /**
   * oan-crop-filter fill: picking a value writes its attributes into other columns of the row, by column → attribute.
   * `ifDefined` only when the value carries the attribute (the user's choice stays otherwise).
   */
  attributeFill?: { always: Record<string, string>; ifDefined: Record<string, string> };
  /** The values allowed for what `attribute` of the row's `field` value is, in list `list` (sexes by species). */
  optionsBy?: { field?: string; list?: string; attribute?: string; values: Record<string, string[]>; fallback: string[] };
  /** Writes attributes of the picked value into another column of the row, for rules to read. */
  copyAttributes?: { column: string; attributes: string[] };
  /** An animal picker: copies fields of the source section's row with the same `matchField`. */
  autofill?: { matchField: string; sourceSectionId: string; fields: Record<string, string> };
  /** Which rows of the source section the picker offers. */
  optionFilter: IntakeCondition[];
  /** An age worked out from this date field of the row. */
  ageFrom?: string;
  /** A date suggested as `baseField` + the `daysKey` attribute of the value picked in `optionsField`. */
  dateOffset?: { baseField: string; daysKey: string; optionsField: string };
  defaultToday: boolean;
  pastOnly: boolean;
  minDate?: string;
  notBefore?: { field: string; message?: string };
  /** A place picker: the fields it writes. */
  geo?: { value: string; hierarchy?: string };
  /** oan-land-picker: the field names one of the subject's plots (picked from their holdings, or typed when not registered). */
  landPicker?: boolean;
  /** oan-fill: where the form fills this field from ("land": the plot picked; "registered": whether it was picked). */
  fill?: string;
  /** widget-data-format.dateFormat ("DD/MM/YYYY"): how a date is shown. The value itself stays YYYY-MM-DD. */
  dateFormat?: string;
  /**
   * oan-season-dates on a season dropdown: the row's `start` and `end` date fields take the picked season's dates, in
   * the year that the form's `year` field holds (a field of a one-row section, crop_year).
   */
  seasonDates?: { start: string; end: string; year: string };
  /**
   * oan-max-column: the number may not be more than what `column` of the row holds (planned area ≤ land area). The
   * message has {value} and {max} put in.
   */
  maxColumn?: { column: string; message?: string };
  /** A map point (oan-geo-point with oan-row-paths): writes the device's location into these columns of the row. */
  point?: { latitude: string; longitude: string };
  /**
   * oan-earlier-stages: a Yes / No question ("Is there an approved plan?") whose Yes means the row starts from the
   * farmer's record of these earlier stages of the survey (planning).
   */
  earlierStages?: string[];
  /**
   * On a land picker: the farmer's earlier records its row can start from (see EarlierPick). Set by readIntakeForm for
   * a picker whose part of the row has an oan-earlier-stages question, or that is an oan-cluster-plan picker.
   */
  earlier?: EarlierPick;
  /**
   * The land picker whose part of the row this column is in (land_id, or cluster_land_id for the cluster columns of a
   * Sowing row): picking a land fills only the columns of its own part.
   */
  part?: string;
  /** oan-hide-when-empty: shown only while it holds a value (a filled column the land picked has nothing for). */
  hideWhenEmpty?: boolean;
  /**
   * oan-sowing, on a column of a table with oan-sowing-register: what of the Sowing row picked this column takes
   * ("land", "cluster_status", "cluster_name", "commodity"). The "land" column is the picker of the Sowing rows.
   */
  sowing?: string;
}

/**
 * A land picker's earlier records: the rows of the farmer's records of earlier stages of the survey (planning,
 * cultivation, sowing), for the crop year and season of the form.
 *
 * - With a `question` (oan-earlier-stages: "Is there an approved plan?", "Is the land recorded earlier?"), a Yes makes
 *   the picker offer those records, and picking one copies its `fill` columns into the row.
 * - An oan-cluster-plan picker has no question: it offers the farmer's lands, and the approved cluster plan of the land
 *   picked (planning stage, cluster register) fills its `earlierColumns`.
 *
 * `prefix` is "cluster_" for the cluster part of a row (cluster_land_id, cluster_region…): a record's cluster columns
 * are read without it. `clustered` records are read from the stages' cluster registers.
 */
export interface EarlierPick {
  prefix: string;
  question?: string;
  stages: string[];
  /** The crop column (commodity) a record is told apart by, in a part without a prefix. */
  crop?: string;
  /** The columns a picked record writes: the picker, the land's, whether it is registered, the crop, the earlier ones. */
  fill: string[];
  land: string[];
  earlierColumns: string[];
  registered?: string;
  /** What the registered column holds for a plot of the Farmer Registry: its option stored as false (is_plot_not_registered). */
  registeredValue?: string;
  clusterPlan: boolean;
  clustered: boolean;
  /** The fields of the form's one-row sections the records are read for (oan-plan-pick names them, else these). */
  farmer: string;
  fan?: string;
  year: string;
  season: string;
}

/** The query of one GET /get_master_data read (data_type, field_name, parent, page_size). */
export type ListParams = Record<string, string | number>;

/** One dropdown list to read: `key` is what the screen keeps it under. */
export interface ListRequest {
  key: string;
  params: ListParams;
}

export interface IntakeSection {
  id: string;
  registerId: string;
  title: string;
  isList: boolean;
  /** A list section that must hold at least one row. */
  required: boolean;
  /** "Add livestock details": the list section's own words for a new row. */
  addTitle?: string;
  fields: IntakeField[];
  /** oan-sowing-register: the register of the form's Sowing table whose rows this table's land is picked from. */
  sowingRegister?: string;
}

export interface IntakeForm {
  formId: string;
  registerId: string;
  title: string;
  sections: IntakeSection[];
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const objects = (value: unknown): Json[] => (Array.isArray(value) ? value.filter(isObject) : []);
const text = (value: unknown): string | undefined => (typeof value === "string" && value.trim() ? value : undefined);
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : []);
const lastPart = (path: unknown): string | undefined => text(path)?.split(".").pop();

const TABLE = "dialog-table";
const KINDS: Record<string, IntakeFieldKind> = {
  text: "text",
  number: "number",
  date: "date",
  "oan-next-due-date": "date",
  select: "select",
  "multi-select": "multi",
  radio: "radio",
  "oan-animal-picker": "animal",
  "oan-age": "age",
  "geo-hierarchy": "geo",
};

/** The widgets of a section in screen order: panels hold widgets and more panels. */
function panelWidgets(panels: unknown, found: Json[] = []): Json[] {
  for (const panel of objects(panels)) {
    found.push(...objects(panel.widgets));
    panelWidgets(panel.panels, found);
  }
  return found;
}

function readCondition(raw: unknown): IntakeCondition | null {
  if (!isObject(raw)) return null;
  // A rule may name its field by data path ("<register_id>.farmer_id"); the row holds it by its name.
  const field = lastPart(raw.field);
  const operator = text(raw.operator);
  if (!field || !operator) return null;
  const when = readCondition(raw.when);
  return { field, operator, value: raw.value, ...(when ? { when } : {}) };
}

/** The rules of widget-data-options: a list of them under `actions`, or one rule written in it directly. */
function readRules(options: Json): IntakeRule[] {
  return [...objects(options.actions), ...(options.action ? [options] : [])].flatMap((a) => {
    const condition = readCondition(a.condition);
    return condition && (a.action === "show" || a.action === "hide" || a.action === "require") ? [{ action: a.action, condition }] : [];
  });
}

function readField(widget: Json): IntakeField | null {
  const kind = KINDS[String(widget.widget ?? "")];
  const path = widget["widget-data-path"];
  const name = text(widget["column-key"]) ?? lastPart(isObject(path) ? path.value : path);
  if (!kind || !name) return null;

  const source = isObject(widget["widget-data-source"]) ? widget["widget-data-source"] : {};
  const params = isObject(source.params) ? source.params : {};
  const options = isObject(widget["widget-data-options"]) ? widget["widget-data-options"] : {};
  const format = isObject(widget["widget-data-format"]) ? widget["widget-data-format"] : {};
  // oan-row-validation: checks of the row's entry, the same as widget-data-validation.
  const rowValidation = isObject(widget["oan-row-validation"]) ? widget["oan-row-validation"] : {};
  const validation = { ...(isObject(widget["widget-data-validation"]) ? widget["widget-data-validation"] : {}), ...rowValidation };
  const filterBy = isObject(widget["widget-filter-by"]) ? widget["widget-filter-by"] : null;
  const optionsBy = isObject(widget["widget-options-by"]) ? widget["widget-options-by"] : null;
  const copy = isObject(widget["widget-copy-attributes"]) ? widget["widget-copy-attributes"] : null;
  const autofill = isObject(widget["widget-autofill"]) ? widget["widget-autofill"] : null;
  const offset = isObject(widget["widget-date-offset"]) ? widget["widget-date-offset"] : null;
  const ageFrom = isObject(widget["widget-age-from-date"]) ? text(widget["widget-age-from-date"].baseField) : undefined;

  const field: IntakeField = {
    name,
    label: text(widget["widget-label"]) ?? name,
    kind,
    stored: path !== undefined && path !== null && path !== "",
    // oan-required: required whatever widget-required says.
    required: widget["widget-required"] === true || widget["oan-required"] === true || rowValidation.required === true,
    readOnly: widget["widget-readonly"] === true,
    hidden: widget["column-visible-in-table"] === false,
    integer: format.numericType === "integer",
    placeholder: text(widget["widget-data-placeholder"]) ?? text(widget["widget-placeholder"]),
    pattern: text(validation.pattern),
    patternMessage: text(validation.patternMessage),
    rules: readRules(options),
    hideValues: strings(widget["widget-hide-values"]),
    optionFilter: objects(widget["widget-option-filter"]).flatMap((c) => readCondition(c) ?? []),
    ageFrom,
    defaultToday: widget["widget-data-default"] === "today",
    pastOnly: format.dateConstraint === "past-only",
    minDate: text(options.minDate),
  };

  const catalog = readCatalog(source, params);
  if (catalog) field.catalog = catalog;
  const fixed = objects(source.options).map((o): IntakeOption => ({ value: String(o.value), label: text(o.label) ?? String(o.value), raw: o.value }));
  if (fixed.length) field.options = fixed;
  if (filterBy && text(filterBy.field) && text(filterBy.attribute)) {
    field.filterBy = { field: String(filterBy.field), attribute: String(filterBy.attribute), fallback: text(filterBy.fallback) };
  }
  if (optionsBy) {
    const values = isObject(optionsBy.values) ? Object.fromEntries(Object.entries(optionsBy.values).map(([k, v]) => [k, strings(v)])) : {};
    field.optionsBy = { field: text(optionsBy.field), list: text(optionsBy.list), attribute: text(optionsBy.attribute), values, fallback: strings(optionsBy.default) };
  }
  const cropFilter = isObject(widget["oan-crop-filter"]) ? widget["oan-crop-filter"] : null;
  const category = text(cropFilter?.category);
  if (category) field.filterBy = { field: category, attribute: category, alternatives: ["category", `${category}_id`], fallback: "all", lenient: true };
  const earlier = strings(widget["oan-earlier-stages"]).filter(Boolean);
  if (earlier.length) field.earlierStages = earlier;
  const maxColumn = text(widget["oan-max-column"]);
  if (maxColumn) field.maxColumn = { column: maxColumn, message: text(widget["oan-max-message"]) };
  if (cropFilter && (isObject(cropFilter.fill) || isObject(cropFilter.fill_if_defined))) {
    const pairs = (raw: unknown) => (isObject(raw) ? Object.fromEntries(Object.entries(raw).flatMap(([column, attribute]) => (text(attribute) ? [[column, String(attribute)]] : []))) : {});
    field.attributeFill = { always: pairs(cropFilter.fill), ifDefined: pairs(cropFilter.fill_if_defined) };
  }
  const varietyOf = text(widget["oan-variety-of"]);
  if (varietyOf) field.filterBy = { field: varietyOf, attribute: varietyOf, alternatives: [`${varietyOf}_id`, "crop", "crop_commodity"], lenient: true };
  if (copy && text(copy.column)) field.copyAttributes = { column: String(copy.column), attributes: strings(copy.attributes) };
  if (autofill && text(autofill.matchField) && text(autofill.sourceSectionId) && isObject(autofill.fields)) {
    field.autofill = {
      matchField: String(autofill.matchField),
      sourceSectionId: String(autofill.sourceSectionId),
      fields: Object.fromEntries(Object.entries(autofill.fields).map(([target, from]) => [target, String(from)])),
    };
  }
  if (offset && text(offset.baseField) && text(offset.daysKey) && text(offset.optionsField)) {
    field.dateOffset = { baseField: String(offset.baseField), daysKey: String(offset.daysKey), optionsField: String(offset.optionsField) };
  }
  if (text(validation.notBeforeField)) field.notBefore = { field: String(validation.notBeforeField), message: text(validation.notBeforeFieldMessage) };
  if (kind === "geo" && isObject(path)) field.geo = { value: name, hierarchy: lastPart(path.hierarchy) };
  if (widget["oan-land-picker"] === true) field.landPicker = true;
  if (widget["oan-hide-when-empty"] === true) field.hideWhenEmpty = true;
  const sowing = text(widget["oan-sowing"]);
  if (sowing) field.sowing = sowing;
  const fill = text(widget["oan-fill"]);
  if (fill) field.fill = fill;
  const seasonDates = isObject(widget["oan-season-dates"]) ? widget["oan-season-dates"] : null;
  const [start, end, year] = [lastPart(seasonDates?.start), lastPart(seasonDates?.end), lastPart(seasonDates?.year)];
  if (start && end && year) field.seasonDates = { start, end, year };
  const dateFormat = text(format.dateFormat);
  if (kind === "date" && dateFormat) field.dateFormat = dateFormat;
  return field;
}

/** The top of the geo tree: a list whose parent is the country needs no other field picked first. */
const COUNTRY_PARENT = "ET";
/** Master Data serves at most 1000 rows a page; every form list is far smaller. */
const PAGE_SIZE = 1000;

/** The read of a Master Data attribute named by id only (widget-data-source params.attribute_id, widget-options-by list). */
export const attributeParams = (attribute: string): ListParams => ({ data_type: "attribute", field_name: attribute, page_size: PAGE_SIZE });

/**
 * The list behind a dropdown. A source with service "get_master_data" is read with its own params; an attribute list is
 * kept under its field_name (the name filter-by and options-by use), any other under data_type:field_name. A params
 * parent other than the country is the name of the field whose value is the parent: the list is read once it is picked.
 * A source naming only params.attribute_id is an attribute list.
 */
function readCatalog(source: Json, params: Json): IntakeField["catalog"] {
  const valueKey = text(source.valueKey) ?? "value_id";
  const attributeId = text(params.attribute_id);
  if (attributeId) return { attribute: attributeId, valueKey, params: attributeParams(attributeId) };
  const name = text(params.field_name);
  if (source.service !== "get_master_data" || !name) return undefined;
  const dataType = text(params.data_type) ?? "attribute";
  const sent = Object.fromEntries(Object.entries(params).filter(([, v]) => typeof v === "string" || typeof v === "number")) as ListParams;
  const parent = text(params.parent);
  const parentField = parent && parent !== COUNTRY_PARENT ? parent : undefined;
  return { attribute: dataType === "attribute" ? name : `${dataType}:${name}`, valueKey, params: sent, ...(parentField ? { parentField } : {}) };
}

/** What a dropdown's list is kept under for this row; none while the field it hangs under is empty. */
export function listKey(field: IntakeField, row?: Record<string, string>): string | undefined {
  const catalog = field.catalog;
  if (!catalog) return undefined;
  if (!catalog.parentField) return catalog.attribute;
  const parent = row?.[catalog.parentField]?.trim();
  return parent ? `${catalog.attribute}@${parent}` : undefined;
}

/** The read of a dropdown's list for this row: its params, with the parent field's value as parent. */
export function listRequest(field: IntakeField, row?: Record<string, string>): ListRequest | undefined {
  const key = listKey(field, row);
  if (!key || !field.catalog) return undefined;
  const { params, parentField } = field.catalog;
  return { key, params: parentField ? { ...params, parent: row![parentField].trim() } : params };
}

/**
 * A map-point widget (oan-geo-point) is drawn as its two coordinates: plain numbers the registry stores as they are.
 * One whose coordinates go to other columns of the row (oan-row-paths) that the table has is drawn as a location
 * button writing into them (readIntakeForm); without those columns, as the two numbers.
 */
function readPoint(widget: Json, columns: Json[]): IntakeField[] {
  const rowPaths = isObject(widget["oan-row-paths"]) ? widget["oan-row-paths"] : null;
  const latitude = lastPart(rowPaths?.latitude);
  const longitude = lastPart(rowPaths?.longitude);
  const has = (name: string) => columns.some((c) => text(c["column-key"]) === name || lastPart(c["widget-data-path"]) === name);
  const label = text(widget["widget-label"]) ?? "Location";
  if (latitude && longitude && has(latitude) && has(longitude)) {
    const name = text(widget["column-key"]) ?? `${latitude}:${longitude}`;
    // Shown in the entry whatever column-visible-in-table says: that only keeps it out of the table's summary.
    return [{ name, label, kind: "point", stored: false, required: false, readOnly: widget["widget-readonly"] === true, hidden: false, integer: false, rules: [], hideValues: [], optionFilter: [], defaultToday: false, pastOnly: false, point: { latitude, longitude } }];
  }
  const path = isObject(widget["widget-data-path"]) ? widget["widget-data-path"] : (rowPaths ?? {});
  return (["latitude", "longitude"] as const).flatMap((part) => {
    const name = lastPart(path[part]);
    if (!name) return [];
    return [{ name, label: `${label} ${part}`, kind: "number" as const, stored: true, required: false, readOnly: widget["widget-readonly"] === true, hidden: false, integer: false, rules: [], hideValues: [], optionFilter: [], defaultToday: false, pastOnly: false }];
  });
}

/** The columns a location button writes into are filled by the form: saved although read-only (oan-fill "point"). */
function withPointTargets(fields: IntakeField[]): IntakeField[] {
  const targets = new Set(fields.flatMap((f) => (f.point ? [f.point.latitude, f.point.longitude] : [])));
  return targets.size ? fields.map((f) => (targets.has(f.name) && !f.fill ? { ...f, fill: "point" } : f)) : fields;
}

/** Columns a land's or an earlier record's fill leaves alone: what was done this stage (dates, areas, yields, inputs). */
const OWN_TO_STAGE = /(^|_)(date|area_sown|crop_area|planned_area|area_harvested|growth_duration_days|yield|seed_qty|seed_class|seed_source|fertilizer_type|fertilizer_qty|qty_harvested)$/;
const fillable = (name: string) => !OWN_TO_STAGE.test(name) && name !== "expected_yield";

/**
 * Which part of a row a column is in: "cluster_" for the cluster columns of a row that has both an independent and a
 * cluster land (cluster_land_id, a column shown only for CLUSTERED), "" otherwise. cluster_status is of both.
 */
const partOf = (field: IntakeField): string => (/(^|_)cluster_(?!status$)/.test(field.name) || JSON.stringify(field.rules).includes('"CLUSTERED"') ? "cluster_" : "");

/** The start of the range a date column ends: start_date for end_date, season_start for season_end, date_from for date_to. */
const startNameOf = (name: string): string | undefined => {
  const start = name.replace(/(^|_)end(?=_|$)/, "$1start");
  if (start !== name) return start;
  const from = name.replace(/(^|_)to(?=_|$)/, "$1from");
  return from !== name ? from : undefined;
};

/**
 * Each end date of a row is checked against its start date (notBefore), also when the form does not say so itself
 * (widget-data-validation notBeforeField): the end and start dates a season puts in the row (oan-season-dates), a date
 * worked out from another (widget-date-offset: Next due date from Given on), and a date column named as the end of
 * another's range (end_date after start_date). What the form says is kept.
 */
function withDateOrder(fields: IntakeField[]): IntakeField[] {
  const dates = new Map(fields.filter((f) => f.kind === "date").map((f) => [f.name, f]));
  const startOf = new Map<string, string>();
  for (const f of fields) {
    if (f.seasonDates && dates.has(f.seasonDates.start)) startOf.set(f.seasonDates.end, f.seasonDates.start);
    if (f.dateOffset && dates.has(f.dateOffset.baseField)) startOf.set(f.name, f.dateOffset.baseField);
  }
  return fields.map((f) => {
    if (f.kind !== "date" || f.notBefore) return f;
    const start = dates.get(startOf.get(f.name) ?? startNameOf(f.name) ?? "");
    return start && start !== f ? { ...f, notBefore: { field: start.name, message: `${f.label} cannot be before ${start.label}.` } } : f;
  });
}

/**
 * The land pickers of a table with their earlier records (EarlierPick), and each column marked with the picker of its
 * part. `raw` holds each picker's widget, for oan-cluster-plan and oan-plan-pick.
 */
function withLandParts(fields: IntakeField[], raw: Map<string, Json>): IntakeField[] {
  const pickers = fields.filter((f) => f.landPicker);
  if (!pickers.length) return fields;
  const parts = new Map<string, string>();
  const picks = new Map<string, EarlierPick>();
  for (const picker of pickers) {
    const widget = raw.get(picker.name) ?? {};
    const prefix = picker.name.startsWith("cluster_") ? "cluster_" : "";
    const clusterPlan = widget["oan-cluster-plan"] === true;
    const members = fields.filter((f) => clusterPlan || partOf(f) === prefix);
    for (const f of members) if (!parts.has(f.name) || f.name === picker.name) parts.set(f.name, picker.name);
    const filled = (how: string) => members.filter((f) => f.fill === how && f.name !== picker.name && fillable(f.name)).map((f) => f.name);
    const question = members.find((f) => f.earlierStages?.length);
    const crop = prefix ? undefined : fields.find((f) => f.name === "commodity")?.name;
    const land = filled("land");
    const earlierColumns = filled("earlier").filter((name) => name !== crop);
    const registeredField = members.find((f) => f.fill === "registered");
    const registered = registeredField?.name;
    const stages = clusterPlan ? ["planning"] : (question?.earlierStages ?? []);
    if (!stages.length) continue;
    const plan = isObject(widget["oan-plan-pick"]) ? widget["oan-plan-pick"] : null;
    const planFill = strings(plan?.fill).map((f) => lastPart(f) ?? f);
    picks.set(picker.name, {
      prefix,
      ...(question && !clusterPlan ? { question: question.name } : {}),
      stages,
      ...(crop ? { crop } : {}),
      // A plan picked also says whether its plot is registered, even when oan-plan-pick does not list that column.
      fill: planFill.length ? [...new Set([picker.name, ...planFill, ...(registered && !clusterPlan ? [registered] : [])])] : [picker.name, ...land, ...(registered ? [registered] : []), ...(crop ? [crop] : []), ...earlierColumns],
      land,
      earlierColumns,
      ...(registered ? { registered, registeredValue: registeredField?.options?.find((o) => o.raw === false)?.value ?? "false" } : {}),
      clusterPlan,
      clustered: clusterPlan || prefix !== "",
      farmer: lastPart(plan?.farmer) ?? "farmer_id",
      fan: lastPart(plan?.fan) ?? "fayda_fan_id",
      year: lastPart(plan?.year) ?? "crop_year",
      season: lastPart(plan?.season) ?? "production_season",
    });
  }
  return fields.map((f) => {
    const part = parts.get(f.name);
    const earlier = picks.get(f.name);
    return part || earlier ? { ...f, ...(part ? { part } : {}), ...(earlier ? { earlier } : {}) } : f;
  });
}

const order = (value: unknown, fallback: number) => (typeof value === "number" ? value : fallback);

/**
 * The form of a GET /registry_intake_form answer: its sections in tab and section order, each with its fields in
 * screen order. A widget of a kind the screen does not draw is left out; a payload that is not a form gives no sections.
 */
export function readIntakeForm(answer: { register_id?: string; form_id?: string; intake_form?: unknown } | null | undefined): IntakeForm {
  const raw = isObject(answer?.intake_form) ? answer.intake_form : {};
  const form: IntakeForm = {
    formId: text(answer?.form_id) ?? text(raw.form_id) ?? "",
    registerId: text(answer?.register_id) ?? text(raw.register_id) ?? "",
    title: text(raw.form_description) ?? text(raw.form_mnemonic) ?? "",
    sections: [],
  };
  const seen = new Set<string>();
  const tabs = objects(raw.tabs).map((tab, i) => ({ tab, at: order(tab.tab_order, i) })).sort((a, b) => a.at - b.at);
  for (const { tab } of tabs) {
    const sections = objects(tab.sections).map((section, i) => ({ section, at: order(section.section_order, i) })).sort((a, b) => a.at - b.at);
    for (const { section } of sections) {
      const id = text(section.section_id);
      const registerId = text(section.section_register_id);
      if (!id || !registerId || seen.has(id)) continue;
      seen.add(id);
      const schema = isObject(section.section_ui_schema) ? section.section_ui_schema : {};
      const widgets = panelWidgets(schema.panels);
      const table = widgets.find((w) => w.widget === TABLE);
      const columns = table ? objects(table["widget-data-columns"]) : widgets;
      form.sections.push({
        id,
        registerId,
        title: text(schema["section-title"]) ?? text(section.section_description) ?? id,
        isList: section.is_list === true || !!table,
        required: table?.["widget-required"] === true,
        addTitle: text(table?.["widget-data-dialog-title-add"]),
        fields: withDateOrder(withLandParts(
          withPointTargets(columns.flatMap((w) => (w.widget === "oan-geo-point" ? readPoint(w, columns) : (readField(w) ?? [])))),
          new Map(columns.flatMap((w) => (w["oan-land-picker"] === true && text(w["column-key"]) ? [[String(w["column-key"]), w] as const] : []))),
        )),
        ...(text(table?.["oan-sowing-register"]) ? { sowingRegister: String(table!["oan-sowing-register"]) } : {}),
      });
    }
  }
  return form;
}

/**
 * `form` without the sections a survey leaves out, named by section title or id (case and spaces ignored). A section left
 * out is neither a step on screen nor sent: its fields stay empty, as when the user skips them. The same form when
 * nothing is left out.
 */
export function withoutSections(form: IntakeForm, hidden: readonly string[] | undefined): IntakeForm {
  const key = (value: string) => value.trim().toLowerCase();
  const names = new Set((hidden ?? []).map(key));
  if (!names.size) return form;
  const sections = form.sections.filter((s) => !names.has(key(s.title)) && !names.has(key(s.id)));
  // A form with every section left out would have no step to show: keep it whole.
  return sections.length === form.sections.length || !sections.length ? form : { ...form, sections };
}

/**
 * The dropdown lists one section needs to be drawn and checked: those of its own fields, and those of the fields a
 * picker of it copies from its source section (their values are shown and checked here too). A list under another
 * field's value (zones of a region) is asked for each of `rows` that holds that value.
 */
export function sectionLists(form: IntakeForm, section: IntakeSection, rows: Record<string, string>[] = []): ListRequest[] {
  const found = new Map<string, ListRequest>();
  const add = (field: IntakeField | undefined, row?: Record<string, string>) => {
    const list = field && listRequest(field, row);
    if (list) found.set(list.key, list);
    if (field?.optionsBy?.list) found.set(field.optionsBy.list, { key: field.optionsBy.list, params: attributeParams(field.optionsBy.list) });
  };
  for (const field of section.fields) {
    add(field);
    if (field.catalog?.parentField) for (const row of rows) add(field, row);
    if (!field.autofill) continue;
    const source = form.sections.find((s) => s.id === field.autofill?.sourceSectionId);
    for (const name of Object.values(field.autofill.fields)) add(source?.fields.find((f) => f.name === name));
  }
  return [...found.values()];
}

/** The keys of the lists a section needs whatever its rows hold (see sectionLists). */
export const sectionAttributes = (form: IntakeForm, section: IntakeSection): string[] => sectionLists(form, section).map((l) => l.key);

/** Every dropdown list the form needs whatever its rows hold, once. */
export const catalogLists = (form: IntakeForm): ListRequest[] => [...new Map(form.sections.flatMap((s) => sectionLists(form, s)).map((l) => [l.key, l])).values()];

/** The keys of catalogLists. */
export const catalogAttributes = (form: IntakeForm): string[] => catalogLists(form).map((l) => l.key);
