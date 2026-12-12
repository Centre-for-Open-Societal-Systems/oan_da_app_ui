// A registry intake form as the staff host renders it (render_intake_form): tabs → sections → section_ui_schema panels →
// widgets. A list section is one dialog-table whose columns are its fields. readIntakeForm turns that payload into the
// sections and fields the screen draws; nothing about a particular registry is written here.

export type IntakeFieldKind = "text" | "number" | "date" | "select" | "multi" | "radio" | "animal" | "age" | "geo";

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
  /** The Master Data list behind a dropdown and the column of it the registry stores. */
  catalog?: { attribute: string; valueKey: string };
  options?: IntakeOption[];
  /** Values of the list the form never offers. */
  hideValues: string[];
  /** Only the values whose `attribute` is what the row's `field` holds (breeds of the species picked). */
  filterBy?: { field: string; attribute: string; fallback?: string };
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
  const field = text(raw.field);
  const operator = text(raw.operator);
  if (!field || !operator) return null;
  const when = readCondition(raw.when);
  return { field, operator, value: raw.value, ...(when ? { when } : {}) };
}

function readRules(options: Json): IntakeRule[] {
  return objects(options.actions).flatMap((a) => {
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
  const validation = isObject(widget["widget-data-validation"]) ? widget["widget-data-validation"] : {};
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
    required: widget["widget-required"] === true,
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

  const attribute = text(params.attribute_id);
  if (attribute) field.catalog = { attribute, valueKey: text(source.valueKey) ?? "value_id" };
  const fixed = objects(source.options).map((o): IntakeOption => ({ value: String(o.value), label: text(o.label) ?? String(o.value), raw: o.value }));
  if (fixed.length) field.options = fixed;
  if (filterBy && text(filterBy.field) && text(filterBy.attribute)) {
    field.filterBy = { field: String(filterBy.field), attribute: String(filterBy.attribute), fallback: text(filterBy.fallback) };
  }
  if (optionsBy) {
    const values = isObject(optionsBy.values) ? Object.fromEntries(Object.entries(optionsBy.values).map(([k, v]) => [k, strings(v)])) : {};
    field.optionsBy = { field: text(optionsBy.field), list: text(optionsBy.list), attribute: text(optionsBy.attribute), values, fallback: strings(optionsBy.default) };
  }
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
  return field;
}

/** A map-point widget (oan-geo-point) is drawn as its two coordinates: plain numbers the registry stores as they are. */
function readPoint(widget: Json): IntakeField[] {
  const path = isObject(widget["widget-data-path"]) ? widget["widget-data-path"] : {};
  const label = text(widget["widget-label"]) ?? "Location";
  return (["latitude", "longitude"] as const).flatMap((part) => {
    const name = lastPart(path[part]);
    if (!name) return [];
    return [{ name, label: `${label} ${part}`, kind: "number" as const, stored: true, required: false, readOnly: widget["widget-readonly"] === true, hidden: false, integer: false, rules: [], hideValues: [], optionFilter: [], defaultToday: false, pastOnly: false }];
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
        fields: columns.flatMap((w) => (w.widget === "oan-geo-point" ? readPoint(w) : (readField(w) ?? []))),
      });
    }
  }
  return form;
}

/**
 * The dropdown lists one section needs to be drawn and checked: those of its own fields, and those of the fields a
 * picker of it copies from its source section (their values are shown and checked here too).
 */
export function sectionAttributes(form: IntakeForm, section: IntakeSection): string[] {
  const found = new Set<string>();
  const add = (field: IntakeField | undefined) => {
    if (field?.catalog) found.add(field.catalog.attribute);
    if (field?.optionsBy?.list) found.add(field.optionsBy.list);
  };
  for (const field of section.fields) {
    add(field);
    if (!field.autofill) continue;
    const source = form.sections.find((s) => s.id === field.autofill?.sourceSectionId);
    for (const name of Object.values(field.autofill.fields)) add(source?.fields.find((f) => f.name === name));
  }
  return [...found];
}

/** Every dropdown list the form names, once. */
export function catalogAttributes(form: IntakeForm): string[] {
  const found = new Set<string>();
  for (const section of form.sections) {
    for (const field of section.fields) {
      if (field.catalog) found.add(field.catalog.attribute);
      if (field.optionsBy?.list) found.add(field.optionsBy.list);
    }
  }
  return [...found];
}
