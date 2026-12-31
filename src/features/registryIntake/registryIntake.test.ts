import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetMasterData } from "@/features/masterData";
import { useAuthStore } from "@/store/useAuthStore";
import { loadIntakeCatalogs, readCatalogRows, type IntakeCatalogs } from "./catalogs";
import { catalogAttributes, readIntakeForm, sectionAttributes } from "./form";
import { ageFrom, buildSectionRecords, deriveValues, emptyValues, fieldChoices, fieldId, fillKnownValues, isFieldRequired, knownFieldNames, isFieldVisible, pickerAccepts, validateIntake, type IntakeValues } from "./rules";
import { listIntakeForms } from "./api";
import { describeIntakeSubmitError, IntakeSubmitError, submitIntake, type IntakeProgress } from "./submit";
import { loadIntakeForm } from "./useIntakeForm";

// Minimal in-memory Storage so the persisted auth store runs under Node.
class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() { return this.map.size; }
  clear() { this.map.clear(); }
  getItem(k: string) { return this.map.get(k) ?? null; }
  key(i: number) { return [...this.map.keys()][i] ?? null; }
  removeItem(k: string) { this.map.delete(k); }
  setItem(k: string, v: string) { this.map.set(k, String(v)); }
}

const OWN = "reg-holding";
const ANIMAL_REG = "reg-animal";
const EVENT_REG = "reg-event";
const HOLDING = "holding";
const ANIMALS = "animals";
const EVENTS = "events";

const catalog = (attribute: string, valueKey = "value_id") => ({ type: "api", service: "attributes", params: { attribute_id: attribute }, labelKey: "value_display", valueKey });
const rule = (action: string, field: string, operator: string, value?: unknown) => ({ action, condition: { field, operator, ...(value === undefined ? {} : { value }) } });

// The shapes of GET /registry_intake_form?form_name=livestock on development (2026-12-05), shortened.
const ANSWER = {
  form_name: "livestock",
  register_id: OWN,
  form_id: "form-1",
  intake_form: {
    form_id: "form-1",
    register_id: OWN,
    form_description: "Livestock intake",
    tabs: [
      {
        tab_order: 10,
        sections: [
          {
            section_id: EVENTS,
            section_register_id: EVENT_REG,
            section_order: 30,
            is_list: true,
            section_ui_schema: {
              "section-title": "Health events",
              panels: [
                {
                  widgets: [
                    {
                      widget: "dialog-table",
                      "widget-data-path": `${EVENT_REG}.records`,
                      "widget-data-dialog-title-add": "Add health event",
                      "widget-data-columns": [
                        {
                          "column-key": "ear_tag_id",
                          widget: "oan-animal-picker",
                          "widget-data-path": "ear_tag_id",
                          "widget-label": "Animal",
                          "widget-autofill": { matchField: "ear_tag_id", sourceSectionId: ANIMALS, fields: { species: "species", age: "age" } },
                          "widget-option-filter": [{ field: "health_status", operator: "notIn", value: ["DECEASED"] }],
                          "widget-data-options": { actions: [rule("require", "ear_tag_id", "empty")] },
                        },
                        { "column-key": "species", widget: "select", "widget-data-path": "species", "widget-label": "Species", "widget-readonly": true, "widget-data-source": catalog("SPECIES") },
                        { "column-key": "age", widget: "text", "widget-data-path": "age", "widget-label": "Age", "widget-readonly": true },
                        { "column-key": "event_type", widget: "select", "widget-data-path": "event_type", "widget-label": "Event type", "widget-data-source": catalog("EVENT_TYPE", "value_code") },
                        {
                          "column-key": "disease_type",
                          widget: "select",
                          "widget-data-path": "disease_type",
                          "widget-label": "Disease",
                          "widget-data-source": catalog("DISEASE"),
                          "widget-data-options": { actions: [rule("show", "event_type", "equals", "DISEASE"), rule("require", "event_type", "equals", "DISEASE")] },
                        },
                        { "column-key": "date_onset", widget: "date", "widget-data-path": "date_onset", "widget-label": "Date of onset" },
                        {
                          "column-key": "date_resolution",
                          widget: "date",
                          "widget-data-path": "date_resolution",
                          "widget-label": "Date of resolution",
                          "widget-data-validation": { notBeforeField: "date_onset", notBeforeFieldMessage: "Date of resolution cannot be before date of onset" },
                        },
                        {
                          "column-key": "is_notifiable",
                          widget: "radio",
                          "widget-data-path": "is_notifiable",
                          "widget-label": "Notifiable",
                          "widget-data-source": { type: "static", options: [{ label: "Yes", value: true }, { label: "No", value: false }] },
                        },
                        { "column-key": "vaccine_type", widget: "select", "widget-data-path": "vaccine_type", "widget-label": "Vaccine", "widget-data-source": catalog("VACCINE") },
                        { "column-key": "given_on", widget: "date", "widget-data-path": "given_on", "widget-label": "Given on" },
                        {
                          "column-key": "next_due_date",
                          widget: "oan-next-due-date",
                          "widget-data-path": "next_due_date",
                          "widget-label": "Next due date",
                          "widget-date-offset": { baseField: "given_on", daysKey: "interval_days", listCode: "VACCINE", optionsField: "vaccine_type" },
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          },
          {
            section_id: HOLDING,
            section_register_id: OWN,
            section_order: 10,
            is_list: false,
            section_ui_schema: {
              "section-title": "Holding",
              panels: [
                {
                  panels: [
                    {
                      widgets: [
                        {
                          widget: "text",
                          "widget-data-path": `${OWN}.farmer_id`,
                          "widget-label": "Farmer ID",
                          "widget-required": true,
                          "widget-data-placeholder": "FR- followed by 10 digits",
                          "widget-data-validation": { pattern: "^\\s*FR-[0-9]{10}\\s*$", patternMessage: "validation_farmer_id" },
                        },
                        { widget: "geo-hierarchy", "widget-data-path": { value: `${OWN}.geo_lowest_level_value_id`, hierarchy: `${OWN}.geo_code_hierarchy_json` }, "widget-label": "Place", "widget-required": true },
                        { widget: "oan-geo-point", "widget-data-path": { latitude: `${OWN}.latitude`, longitude: `${OWN}.longitude`, location: `${OWN}.geo_lowest_level_value_id` }, "widget-label": "Holding location" },
                        { widget: "signature-pad", "widget-data-path": `${OWN}.signature`, "widget-label": "A widget the screen does not draw" },
                      ],
                    },
                  ],
                },
              ],
            },
          },
          {
            section_id: ANIMALS,
            section_register_id: ANIMAL_REG,
            section_order: 20,
            is_list: true,
            section_ui_schema: {
              "section-title": "Animals",
              panels: [
                {
                  widgets: [
                    {
                      widget: "dialog-table",
                      "widget-required": true,
                      "widget-data-dialog-title-add": "Add animal",
                      "widget-data-columns": [
                        {
                          "column-key": "species",
                          widget: "select",
                          "widget-data-path": "species",
                          "widget-label": "Species",
                          "widget-required": true,
                          "widget-hide-values": ["OTHER"],
                          "widget-copy-attributes": { attributes: ["requires_ear_tag", "is_flock_species"], column: "species_rules" },
                          "widget-data-source": catalog("SPECIES"),
                        },
                        { "column-key": "breed", widget: "select", "widget-data-path": "breed", "widget-label": "Breed", "widget-filter-by": { attribute: "species", field: "species", fallback: "unattributed" }, "widget-data-source": catalog("BREED") },
                        {
                          "column-key": "ear_tag_id",
                          widget: "text",
                          "widget-data-path": "ear_tag_id",
                          "widget-label": "Ear tag",
                          "widget-data-options": { actions: [rule("hide", "species_rules", "contains", "requires_ear_tag=false"), rule("require", "species_rules", "contains", "requires_ear_tag=true")] },
                        },
                        {
                          "column-key": "secondary_identifier",
                          widget: "text",
                          "widget-data-path": "secondary_identifier",
                          "widget-label": "Secondary identifier",
                          "widget-data-options": { actions: [rule("show", "species_rules", "contains", "requires_ear_tag=false")] },
                        },
                        { "column-key": "quantity", widget: "number", "widget-data-path": "quantity", "widget-label": "Head count", "widget-data-format": { numericType: "integer" } },
                        { "column-key": "date_of_birth", widget: "date", "widget-data-path": "date_of_birth", "widget-label": "Date of birth", "widget-data-format": { dateConstraint: "past-only" } },
                        { "column-key": "age", widget: "oan-age", "widget-data-path": "age", "widget-label": "Age", "widget-readonly": true, "widget-age-from-date": { baseField: "date_of_birth" } },
                        {
                          "column-key": "gender",
                          widget: "select",
                          "widget-data-path": "gender",
                          "widget-label": "Sex",
                          "widget-data-source": catalog("SEX", "value_code"),
                          "widget-options-by": { field: "species", list: "SPECIES", attribute: "requires_ear_tag", values: { true: ["SEX_MALE", "SEX_FEMALE"], false: ["SEX_MALE", "SEX_FEMALE", "SEX_MIXED"] }, default: ["SEX_MALE", "SEX_FEMALE"] },
                        },
                        { "column-key": "health_status", widget: "select", "widget-data-path": "health_status", "widget-label": "Health status", "widget-data-source": catalog("HEALTH", "value_code") },
                        { "column-key": "registration_date", widget: "date", "widget-data-path": "registration_date", "widget-label": "Registration date", "widget-data-default": "today" },
                        { "column-key": "species_rules", widget: "text", "widget-label": "Species rules", "widget-readonly": true, "column-visible-in-table": false },
                      ],
                    },
                  ],
                },
              ],
            },
          },
        ],
      },
    ],
  },
};

const row = (id: string, name: string, more: Record<string, unknown> = {}) => ({ id, code: id, name, ...more });
const CATALOGS: IntakeCatalogs = {
  SPECIES: readCatalogRows([
    row("CATTLE", "Cattle", { attributes: { requires_ear_tag: true, is_flock_species: false } }),
    row("POULTRY", "Poultry", { attributes: { requires_ear_tag: false, is_flock_species: true } }),
    row("OTHER", "Other"),
  ]),
  BREED: readCatalogRows([row("BREED_LOCAL", "Local"), row("BREED_BORAN", "Boran", { attributes: { species: "CATTLE" } }), row("BREED_SASSO", "Sasso", { attributes: { species: "POULTRY" } })]),
  SEX: readCatalogRows([row("SEX_MALE", "Male"), row("SEX_FEMALE", "Female"), row("SEX_MIXED", "Mixed")]),
  HEALTH: readCatalogRows([{ id: "HEALTH_HEALTHY", code: "HEALTHY", name: "Healthy" }, { id: "HEALTH_DECEASED", code: "DECEASED", name: "Deceased" }]),
  VACCINE: readCatalogRows([row("VAC_ANTHRAX", "Anthrax", { interval_days: 365 })]),
};

const form = readIntakeForm(ANSWER);
const section = (id: string) => form.sections.find((s) => s.id === id)!;
const field = (sectionId: string, name: string) => section(sectionId).fields.find((f) => f.name === name)!;

const cow = { species: "CATTLE", breed: "BREED_BORAN", ear_tag_id: "ET0000000001", date_of_birth: "2021-05-14", gender: "SEX_FEMALE", health_status: "HEALTHY" };
const filled = (): IntakeValues => ({
  [HOLDING]: [{ farmer_id: "FR-0000000001", geo_lowest_level_value_id: "ET04010101", "@region": "ET04", "@region:name": "Oromia", "@zone": "ET0401", "@woreda": "ET040101", "@kebele": "ET04010101", latitude: "7.29" }],
  [ANIMALS]: [cow],
  [EVENTS]: [{ ear_tag_id: "ET0000000001", event_type: "DISEASE", disease_type: "FMD", is_notifiable: "true" }],
});

describe("readIntakeForm", () => {
  it("reads the sections in the form's order, each with its fields from nested panels or the table's columns", () => {
    expect(form).toMatchObject({ formId: "form-1", registerId: OWN, title: "Livestock intake" });
    expect(form.sections.map((s) => [s.id, s.title, s.isList, s.required])).toEqual([
      [HOLDING, "Holding", false, false],
      [ANIMALS, "Animals", true, true],
      [EVENTS, "Health events", true, false],
    ]);
    expect(section(ANIMALS).addTitle).toBe("Add animal");
    // A map point is drawn as its two coordinates; a widget of an unknown kind is left out.
    expect(section(HOLDING).fields.map((f) => [f.name, f.kind])).toEqual([
      ["farmer_id", "text"],
      ["geo_lowest_level_value_id", "geo"],
      ["latitude", "number"],
      ["longitude", "number"],
    ]);
    expect(field(HOLDING, "geo_lowest_level_value_id").geo).toEqual({ value: "geo_lowest_level_value_id", hierarchy: "geo_code_hierarchy_json" });
  });

  it("reads what each widget says about its field", () => {
    expect(field(ANIMALS, "species")).toMatchObject({ kind: "select", required: true, stored: true, catalog: { attribute: "SPECIES", valueKey: "value_id" }, hideValues: ["OTHER"] });
    expect(field(ANIMALS, "gender").catalog).toEqual({ attribute: "SEX", valueKey: "value_code", params: { data_type: "attribute", field_name: "SEX", page_size: 1000 } });
    expect(field(ANIMALS, "quantity")).toMatchObject({ kind: "number", integer: true });
    expect(field(ANIMALS, "species_rules")).toMatchObject({ stored: false, hidden: true });
    expect(field(ANIMALS, "age")).toMatchObject({ kind: "age", readOnly: true, ageFrom: "date_of_birth" });
    expect(field(EVENTS, "ear_tag_id")).toMatchObject({ kind: "animal", autofill: { matchField: "ear_tag_id", sourceSectionId: ANIMALS } });
    expect(field(EVENTS, "is_notifiable").options).toEqual([{ value: "true", label: "Yes", raw: true }, { value: "false", label: "No", raw: false }]);
    expect(catalogAttributes(form).sort()).toEqual(["BREED", "DISEASE", "EVENT_TYPE", "HEALTH", "SEX", "SPECIES", "VACCINE"]);
  });

  it("names the lists each step needs, so a step without dropdowns asks for none", () => {
    expect(sectionAttributes(form, section(HOLDING))).toEqual([]);
    expect(sectionAttributes(form, section(ANIMALS)).sort()).toEqual(["BREED", "HEALTH", "SEX", "SPECIES"]);
    expect(sectionAttributes(form, section(EVENTS)).sort()).toEqual(["DISEASE", "EVENT_TYPE", "SPECIES", "VACCINE"]);
  });

  it("gives no sections for something that is not a form", () => {
    expect(readIntakeForm(null).sections).toEqual([]);
    expect(readIntakeForm({ intake_form: { tabs: "x" } }).sections).toEqual([]);
  });
});

describe("the form's rules", () => {
  const derived = (animal: Record<string, string>) => deriveValues(form, { ...emptyValues(form), [ANIMALS]: [animal] }, CATALOGS)[ANIMALS][0];

  it("shows and requires fields by what the picked species says", () => {
    const cattle = derived({ species: "CATTLE" });
    expect(cattle.species_rules).toBe("requires_ear_tag=true;is_flock_species=false");
    expect(isFieldVisible(field(ANIMALS, "ear_tag_id"), cattle)).toBe(true);
    expect(isFieldRequired(field(ANIMALS, "ear_tag_id"), cattle)).toBe(true);
    expect(isFieldVisible(field(ANIMALS, "secondary_identifier"), cattle)).toBe(false);

    const poultry = derived({ species: "POULTRY" });
    expect(isFieldVisible(field(ANIMALS, "ear_tag_id"), poultry)).toBe(false);
    expect(isFieldVisible(field(ANIMALS, "secondary_identifier"), poultry)).toBe(true);
    expect(isFieldVisible(field(ANIMALS, "species_rules"), poultry)).toBe(false);
  });

  it("offers a dropdown what the form allows for the row", () => {
    const choices = (name: string, r: Record<string, string>) => fieldChoices(section(ANIMALS), field(ANIMALS, name), r, CATALOGS).map((c) => c.value);
    expect(choices("species", {})).toEqual(["CATTLE", "POULTRY"]);
    // widget-filter-by: a species picked offers its own breeds only; none picked offers the breeds of no species (fallback).
    expect(choices("breed", { species: "CATTLE" })).toEqual(["BREED_BORAN"]);
    expect(choices("breed", {})).toEqual(["BREED_LOCAL"]);
    expect(choices("gender", { species: "CATTLE" })).toEqual(["SEX_MALE", "SEX_FEMALE"]);
    expect(choices("gender", { species: "POULTRY" })).toEqual(["SEX_MALE", "SEX_FEMALE", "SEX_MIXED"]);
    // The column the widget's valueKey names is what the registry stores.
    expect(choices("health_status", {})).toEqual(["HEALTHY", "DECEASED"]);
    // A value the list does not offer any more is kept, so the field never looks empty.
    expect(choices("species", { species: "OTHER" })[0]).toBe("OTHER");
  });

  it("reads a value's attributes wherever Master Data keeps them, and true / false however they are spelled", () => {
    const species = readCatalogRows([{ id: "CATTLE", code: "CATTLE", name: "Cattle", attributes: { value_attributes: { requires_ear_tag: "True", is_flock_species: false } } }]);
    expect(species[0].attributes).toMatchObject({ requires_ear_tag: "True", is_flock_species: false });
    const row = deriveValues(form, { ...emptyValues(form), [ANIMALS]: [{ species: "CATTLE" }] }, { ...CATALOGS, SPECIES: species })[ANIMALS][0];
    expect(row.species_rules).toBe("requires_ear_tag=true;is_flock_species=false");
    expect(fieldChoices(section(ANIMALS), field(ANIMALS, "gender"), row, { ...CATALOGS, SPECIES: species }).map((c) => c.value)).toEqual(["SEX_MALE", "SEX_FEMALE"]);
  });

  it("narrows a list whose rows spell the picked value in another case or in the plural", () => {
    const lists: IntakeCatalogs = {
      ...CATALOGS,
      SPECIES: readCatalogRows([row("Goat", "Goat"), row("Cattle", "Cattle")]),
      BREED: readCatalogRows([row("VAC_CCPP", "CCPP", { attributes: { species: "GOATS" } }), row("VAC_CBPP", "CBPP", { attributes: { species: "CATTLE" } })]),
    };
    const offered = (species: string) => fieldChoices(section(ANIMALS), field(ANIMALS, "breed"), { species }, lists).map((c) => c.value);
    expect(offered("Goat")).toEqual(["VAC_CCPP"]);
    expect(offered("Cattle")).toEqual(["VAC_CBPP"]);
  });

  it("refuses a narrowed dropdown that still holds a value picked for another species", () => {
    const lists: IntakeCatalogs = {
      ...CATALOGS,
      SPECIES: readCatalogRows([row("GOATS", "Goat"), row("SHEEP", "Sheep")]),
      BREED: readCatalogRows([row("B_ABERGELE", "Abergele", { attributes: { species: "Goat" } }), row("B_MENZ", "Menz", { attributes: { species: "Sheep" } })]),
    };
    const breedError = (species: string, breed: string) => {
      const values = { ...filled(), [ANIMALS]: [{ ...filled()[ANIMALS][0], species, breed }] };
      return validateIntake(form, deriveValues(form, values, lists), ANIMALS, { catalogs: lists })[fieldId(ANIMALS, 0, "breed")];
    };
    expect(breedError("SHEEP", "B_ABERGELE")).toBe('Breed: "Abergele" does not go with the Species chosen. Choose another from the list.');
    expect(breedError("SHEEP", "B_MENZ")).toBeUndefined();
    expect(breedError("GOATS", "B_ABERGELE")).toBeUndefined();
  });

  it("puts what the screen knows into the fields of the one-row sections, over a draft's value, and names them all read-only", () => {
    const one = form.sections.find((s) => !s.isList && s.fields.length > 2)!;
    const [first, second, third] = one.fields;
    const list = form.sections.find((s) => s.isList)!;
    const fourth = one.fields[3];
    const start = { ...emptyValues(form), [one.id]: [{ [second.name]: "typed in a draft", [third.name]: "also typed", ...(fourth ? { [fourth.name]: "kept" } : {}) }] };
    // No value for the third (no supervisor on /me): its field is emptied, and read-only all the same.
    const known = { [first.name]: " Suresh ", [second.name]: "0911234411", [third.name]: " ", [list.fields[0].name]: "x", missing_field: "y" };
    const filled = fillKnownValues(form, start, known);
    expect(filled[one.id][0]).toEqual({ [first.name]: "Suresh", [second.name]: "0911234411", ...(fourth ? { [fourth.name]: "kept" } : {}) });
    expect(filled[list.id]).toEqual([]);
    expect(fillKnownValues(form, start, {})[one.id]).toEqual(start[one.id]);
    // Read-only: every field of a one-row section named in `known`, blank or not; not a list section's or one the form lacks.
    expect([...knownFieldNames(form, known)]).toEqual([first.name, second.name, third.name]);
    expect([...knownFieldNames(form, { [first.name]: null })]).toEqual([first.name]);
    expect(knownFieldNames(form, undefined).size).toBe(0);
  });

  it("offers no value of a filtered list for a species none of its rows is attributed to", () => {
    const bare: IntakeCatalogs = { ...CATALOGS, BREED: readCatalogRows([row("BREED_LOCAL", "Local"), row("BREED_BORAN", "Boran")]), SPECIES: readCatalogRows([row("CATTLE", "Cattle")]) };
    expect(fieldChoices(section(ANIMALS), field(ANIMALS, "breed"), { species: "CATTLE" }, bare).map((c) => c.value)).toEqual([]);
    expect(fieldChoices(section(ANIMALS), field(ANIMALS, "breed"), {}, bare).map((c) => c.value)).toEqual(["BREED_LOCAL", "BREED_BORAN"]);
    expect(deriveValues(form, { ...emptyValues(form), [ANIMALS]: [{ species: "CATTLE" }] }, bare)[ANIMALS][0].species_rules).toBe("");
  });

  it("works out the age, the default date, what an animal picker copies and the next due date", () => {
    expect(ageFrom("2021-05-14", "2026-12-05")).toBe("5 years 6 months");
    expect(ageFrom("2026-11-20", "2026-12-05")).toBe("15 days");
    expect(ageFrom("2027-01-01", "2026-12-05")).toBe("");

    const values = deriveValues(form, { ...filled(), [EVENTS]: [{ ear_tag_id: "ET0000000001", vaccine_type: "VAC_ANTHRAX", given_on: "2026-03-15" }] }, CATALOGS);
    expect(values[ANIMALS][0].registration_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(values[ANIMALS][0].age).not.toBe("");
    expect(values[EVENTS][0]).toMatchObject({ species: "CATTLE", age: values[ANIMALS][0].age, next_due_date: "2027-03-15" });
    // A row that names no animal of the form copies nothing.
    expect(deriveValues(form, { ...filled(), [EVENTS]: [{ ear_tag_id: "ET9" }] }, CATALOGS)[EVENTS][0].species).toBe("");
  });
});

describe("validateIntake", () => {
  it("asks for what the form requires and a row of a required list", () => {
    const errors = validateIntake(form, deriveValues(form, emptyValues(form), CATALOGS));
    expect(errors).toEqual({
      [fieldId(HOLDING, 0, "farmer_id")]: "Farmer ID is required.",
      [fieldId(HOLDING, 0, "geo_lowest_level_value_id")]: "Choose the region, zone, woreda and kebele.",
      [ANIMALS]: "Add animal: at least one is needed.",
    });
  });

  it("passes a complete form, and checks patterns, whole numbers, dates and rule-required fields", () => {
    expect(validateIntake(form, deriveValues(form, filled(), CATALOGS))).toEqual({});

    const wrong: IntakeValues = {
      [HOLDING]: [{ ...filled()[HOLDING][0], farmer_id: "FR-12" }],
      [ANIMALS]: [{ ...cow, ear_tag_id: "", quantity: "1.5", date_of_birth: "2999-01-01" }],
      [EVENTS]: [{ ear_tag_id: "ET0000000001", event_type: "DISEASE", date_onset: "2026-10-12", date_resolution: "2026-10-01" }],
    };
    const errors = validateIntake(form, deriveValues(form, wrong, CATALOGS));
    // A staff-portal translation key is not shown; the placeholder says what is expected.
    expect(errors[fieldId(HOLDING, 0, "farmer_id")]).toBe("Farmer ID is not valid. FR- followed by 10 digits.");
    expect(errors[fieldId(ANIMALS, 0, "ear_tag_id")]).toBe("Ear tag is required.");
    expect(errors[fieldId(ANIMALS, 0, "quantity")]).toBe("Head count must be a whole number.");
    expect(errors[fieldId(ANIMALS, 0, "date_of_birth")]).toBe("Date of birth cannot be in the future.");
    expect(errors[fieldId(EVENTS, 0, "disease_type")]).toBe("Disease is required.");
    expect(errors[fieldId(EVENTS, 0, "date_resolution")]).toBe("Date of resolution cannot be before date of onset");
    // Only the section asked for.
    expect(Object.keys(validateIntake(form, deriveValues(form, wrong, CATALOGS), HOLDING))).toEqual([fieldId(HOLDING, 0, "farmer_id")]);
  });

  it("takes a crop year of this year or later only", () => {
    const year = new Date().getFullYear();
    const cropYear = { ...field(HOLDING, "latitude"), name: "crop_year", label: "Crop year", kind: "text" as const, required: false, rules: [] };
    const withYear = { ...form, sections: form.sections.map((s) => (s.id === HOLDING ? { ...s, fields: [...s.fields, cropYear] } : s)) };
    const errorFor = (crop_year: string) => validateIntake(withYear, { ...filled(), [HOLDING]: [{ ...filled()[HOLDING][0], crop_year }] }, HOLDING)[fieldId(HOLDING, 0, "crop_year")];
    const message = `Crop year must be the current year (${year}) or a later year.`;
    expect(errorFor(String(year - 1))).toBe(message);
    expect(errorFor("abcd")).toBe(message);
    expect(errorFor(String(year))).toBeUndefined();
    expect(errorFor(String(year + 1))).toBeUndefined();
    expect(errorFor("")).toBeUndefined();
  });
});

describe("buildSectionRecords", () => {
  const values = deriveValues(form, filled(), CATALOGS);

  it("sends typed values of stored, shown fields, with the place chain", () => {
    expect(buildSectionRecords(form, section(HOLDING), values[HOLDING])).toEqual([
      {
        farmer_id: "FR-0000000001",
        geo_lowest_level_value_id: "ET04010101",
        geo_code_hierarchy_json: {
          lowest_level_value_id: "ET04010101",
          hierarchy: [
            { level: "region", level_id: "l1", level_mnemonic: "region", level_value_id: "ET04", level_value_mnemonic: "Oromia" },
            { level: "zone", level_id: "l2", level_mnemonic: "zone", level_value_id: "ET0401" },
            { level: "woreda", level_id: "l3", level_mnemonic: "woreda", level_value_id: "ET040101" },
            { level: "kebele", level_id: "l4", level_mnemonic: "kebele", level_value_id: "ET04010101" },
          ],
        },
        latitude: 7.29,
      },
    ]);
  });

  it("links rows of another register, leaves out the age and rule columns, and sends what the picker copied", () => {
    const [animal] = buildSectionRecords(form, section(ANIMALS), values[ANIMALS], "row-1");
    expect(animal).toMatchObject({ species: "CATTLE", ear_tag_id: "ET0000000001", link_internal_record_id: "row-1" });
    expect(animal).not.toHaveProperty("age");
    expect(animal).not.toHaveProperty("species_rules");

    const [event] = buildSectionRecords(form, section(EVENTS), values[EVENTS], "row-1");
    expect(event).toEqual({ ear_tag_id: "ET0000000001", species: "CATTLE", event_type: "DISEASE", disease_type: "FMD", is_notifiable: true, link_internal_record_id: "row-1" });
  });

  it("sends nothing for a section with nothing in it", () => {
    expect(buildSectionRecords(form, section(EVENTS), [{}])).toEqual([]);
  });
});

describe("an animal picker", () => {
  it("does not offer an animal whose species the list no longer has", () => {
    const picker = field(EVENTS, "ear_tag_id");
    expect(pickerAccepts(section(EVENTS), picker, { ear_tag_id: "ET1", species: "CATTLE" }, CATALOGS)).toBe(true);
    expect(pickerAccepts(section(EVENTS), picker, { ear_tag_id: "ET7", species: "EQUINES" }, CATALOGS)).toBe(false);
    // An animal entered without a species yet, and a list that could not be read, rule nothing out.
    expect(pickerAccepts(section(EVENTS), picker, { ear_tag_id: "ET8" }, CATALOGS)).toBe(true);
    expect(pickerAccepts(section(EVENTS), picker, { ear_tag_id: "ET7", species: "EQUINES" }, {})).toBe(true);
  });

  it("refuses a row whose picker holds an animal the form does not have", () => {
    const offered = { catalogs: CATALOGS };
    const stale = deriveValues(form, { ...filled(), [EVENTS]: [{ ear_tag_id: "ET7", event_type: "RECOVERY" }] }, CATALOGS);
    expect(validateIntake(form, stale, undefined, offered)).toEqual({
      [fieldId(EVENTS, 0, "ear_tag_id")]: 'Animal: "ET7" cannot be used here any more. Choose another from the list.',
    });
    // The animal of this form is offered, so the same row naming it passes.
    const fine = deriveValues(form, { ...filled(), [EVENTS]: [{ ear_tag_id: "ET0000000001", event_type: "RECOVERY" }] }, CATALOGS);
    expect(validateIntake(form, fine, undefined, offered)).toEqual({});
  });
});

describe("submitIntake and loadIntakeCatalogs", () => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const fetchMock = vi.fn<typeof fetch>();
  const bodyOf = (call: number) => JSON.parse(String(fetchMock.mock.calls[call][1]?.body));

  beforeEach(() => {
    globalThis.sessionStorage = new MemoryStorage();
    globalThis.localStorage = new MemoryStorage();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    resetMasterData();
    useAuthStore.getState().signIn({ id: "u", name: "u", email: "u" }, "DA", { accessToken: "t", refreshToken: "r", expiresAt: Date.now() + 600_000 });
  });

  const saved = { status: "success", data: { submission_id: "sub-1", section_payloads: [{ section_register_id: OWN, records: [{ internal_record_id: "row-1" }] }] } };

  it("saves the form's own register first, links the other sections to its row, then finalizes", async () => {
    fetchMock.mockImplementation(async (input) => (String(input).endsWith("/finalize") ? json({ status: "success", data: { submission_id: "sub-1", application_reference: "APP-7" } }) : json(saved)));
    const steps: IntakeProgress[] = [];

    const done = await submitIntake("livestock", "form-1", form, deriveValues(form, filled(), CATALOGS), null, (p) => steps.push(p));

    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      "/v1/da-services/registry_intake_form",
      "/v1/da-services/registry_intake_form",
      "/v1/da-services/registry_intake_form",
      "/v1/da-services/registry_intake_form/finalize",
    ]);
    expect(bodyOf(0)).toMatchObject({ form_name: "livestock", form_id: "form-1", submission_id: null, section_id: HOLDING, section_register_id: OWN });
    expect(bodyOf(1)).toMatchObject({ submission_id: "sub-1", section_id: ANIMALS, section_register_id: ANIMAL_REG });
    expect(bodyOf(1).section_payload[0].link_internal_record_id).toBe("row-1");
    expect(bodyOf(2).section_payload[0]).toMatchObject({ species: "CATTLE", link_internal_record_id: "row-1" });
    expect(bodyOf(3)).toEqual({ form_name: "livestock", form_id: "form-1", submission_id: "sub-1" });
    expect(steps.map((s) => s.saved)).toEqual([[HOLDING], [HOLDING, ANIMALS], [HOLDING, ANIMALS, EVENTS]]);
    expect(done).toMatchObject({ submissionId: "sub-1", subjectRecordId: "row-1", reference: "APP-7" });
  });

  it("links to the row the newest save of the form's own register answered with, not one it held before", async () => {
    fetchMock.mockImplementation(async (input) => (String(input).endsWith("/finalize") ? json({ status: "success", data: { submission_id: "sub-1" } }) : json(saved)));
    const progress = { submissionId: "sub-1", subjectRecordId: "an-earlier-row", saved: [] };

    const done = await submitIntake("livestock", "form-1", form, deriveValues(form, filled(), CATALOGS), progress, () => {});

    expect(bodyOf(1).section_payload[0].link_internal_record_id).toBe("row-1");
    expect(done.subjectRecordId).toBe("row-1");
  });

  it("names the step a refused save stopped at, with the registry's words, and keeps the steps saved before it", async () => {
    const refusal = "The Livestock Registry did not accept this step: Ear tag ET1 is already registered. Please correct it and submit again.";
    fetchMock
      .mockResolvedValueOnce(json(saved))
      .mockResolvedValueOnce(json({ status: "error", message: refusal, code: "BAD_GATEWAY", details: { registry_message: "Ear tag ET1 is already registered." } }, 502));
    const step = form.sections.find((s) => s.id === ANIMALS)!.title;

    const failed = await submitIntake("livestock", "form-1", form, deriveValues(form, filled(), CATALOGS), null, () => {}).catch((e: unknown) => e);

    expect(failed).toBeInstanceOf(IntakeSubmitError);
    expect(failed).toMatchObject({ step, saved: 1, message: refusal });
    expect(describeIntakeSubmitError(failed)).toBe(`"${step}" was not saved. ${refusal} The step saved before it is kept and will not be sent again.`);
  });

  it("says every step was saved when only sending the survey for approval failed", async () => {
    const unreachable = "The Livestock Registry could not be reached, so we could not send the survey for approval. Please try again in a few minutes.";
    fetchMock.mockImplementation(async (input) => (String(input).endsWith("/finalize") ? json({ status: "error", message: unreachable, code: "SERVICE_UNAVAILABLE" }, 503) : json(saved)));

    const failed = await submitIntake("livestock", "form-1", form, deriveValues(form, filled(), CATALOGS), null, () => {}).catch((e: unknown) => e);

    expect(failed).toMatchObject({ step: null, saved: 3 });
    expect(describeIntakeSubmitError(failed)).toBe(`Every step was saved, but the survey was not sent for approval. ${unreachable} Your saved steps are kept: submit again to retry.`);
  });

  it("saves every part of the form's own register row with the whole row, onto the row the registry named", async () => {
    const part = (id: string, order: number, name: string) => ({
      section_id: id,
      section_register_id: OWN,
      section_order: order,
      section_ui_schema: { panels: [{ widgets: [{ widget: "text", "widget-data-path": `${OWN}.${name}`, "widget-label": name }] }] },
    });
    const child = {
      section_id: "kids",
      section_register_id: "reg-kid",
      section_order: 30,
      is_list: true,
      section_ui_schema: { panels: [{ widgets: [{ widget: "dialog-table", "widget-data-columns": [{ "column-key": "tag", widget: "text", "widget-data-path": "tag", "widget-label": "Tag" }] }] }] },
    };
    const split = readIntakeForm({ register_id: OWN, form_id: "f", intake_form: { tabs: [{ sections: [part("who", 10, "farmer_id"), part("by", 20, "surveyor_name"), child] }] } });
    const ids = ["row-A", "row-A", "row-A"];
    fetchMock.mockImplementation(async (input) => {
      if (String(input).endsWith("/finalize")) return json({ status: "success", data: { submission_id: "sub-1" } });
      return json({ status: "success", data: { submission_id: "sub-1", section_payloads: [{ section_register_id: OWN, records: [{ internal_record_id: ids.shift() }] }] } });
    });

    await submitIntake("livestock", "form-1", split, { who: [{ farmer_id: "FR-1" }], by: [{ surveyor_name: "Abebe" }], kids: [{ tag: "T1" }] }, null, () => {});

    expect(bodyOf(0)).toMatchObject({ section_id: "who", submission_id: null, section_payload: [{ farmer_id: "FR-1", surveyor_name: "Abebe" }] });
    expect(bodyOf(0).section_payload[0]).not.toHaveProperty("internal_record_id");
    expect(bodyOf(1)).toMatchObject({ section_id: "by", submission_id: "sub-1", section_payload: [{ farmer_id: "FR-1", surveyor_name: "Abebe", internal_record_id: "row-A" }] });
    expect(bodyOf(2)).toMatchObject({ section_id: "kids", section_payload: [{ tag: "T1", link_internal_record_id: "row-A" }] });
  });

  it("does not save a section twice on a retry", async () => {
    fetchMock.mockImplementation(async (input) => (String(input).endsWith("/finalize") ? json({ status: "success", data: { submission_id: "sub-1" } }) : json(saved)));
    const progress = { submissionId: "sub-1", subjectRecordId: "row-1", saved: [HOLDING, ANIMALS] };

    await submitIntake("livestock", "form-1", form, deriveValues(form, filled(), CATALOGS), progress, () => {});

    expect(fetchMock.mock.calls).toHaveLength(2);
    expect(bodyOf(0)).toMatchObject({ submission_id: "sub-1", section_id: EVENTS });
  });

  it("reads each list once and leaves out one that fails", async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      return url.includes("field_name=SPECIES") ? json({ status: "success", data: [{ id: "CATTLE", code: "CATTLE", name: "Cattle", parent: null, requires_ear_tag: true }] }) : json({ status: "error", message: "Not found" }, 404);
    });

    const catalogs = await loadIntakeCatalogs(form);

    expect(fetchMock.mock.calls).toHaveLength(7);
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toContain("/v1/da-services/get_master_data?data_type=attribute&field_name=SPECIES&page_size=1000");
    expect(catalogs).toEqual({ SPECIES: [{ id: "CATTLE", code: "CATTLE", name: "Cattle", attributes: { requires_ear_tag: true } }] });
  });

  it("lists a survey's intake forms by form_name, leaving out rows without a form_id", async () => {
    // GET /get_all_intake_forms?form_name=cropsown on development (2026-12-14), shortened.
    const forms = [
      { form_description: "Cultivation intake form", form_id: "6be15ab9", form_mnemonic: "Crop cultivation intake", register_id: "reg-crop", register_mnemonic: "CropSown", number_of_verifications: 0, used_only_in_ingestion_pipeline: false },
      { form_description: "Harvesting intake form", form_id: "52150a37", form_mnemonic: "Crop harvesting intake", register_id: "reg-crop", register_mnemonic: "CropSown", number_of_verifications: 0, used_only_in_ingestion_pipeline: false },
      { form_description: "Broken row", form_id: "" },
    ];
    fetchMock.mockResolvedValueOnce(json({ status: "success", data: forms }));

    const listed = await listIntakeForms("cropsown");
    expect(String(fetchMock.mock.calls[0][0])).toBe("/v1/da-services/get_all_intake_forms?form_name=cropsown");
    expect(listed.map((f) => [f.form_id, f.form_description])).toEqual([["6be15ab9", "Cultivation intake form"], ["52150a37", "Harvesting intake form"]]);

    fetchMock.mockResolvedValueOnce(json({ status: "success", data: null }));
    await expect(listIntakeForms("livestock")).resolves.toEqual([]);
  });

  it("shares one read of the form between two screens that ask at the same time, and reads again afterwards", async () => {
    fetchMock.mockImplementation(async (input) => (String(input).includes("/registry_intake_form") ? json({ status: "success", data: ANSWER }) : json({ status: "success", data: [] })));
    const formCalls = () => fetchMock.mock.calls.filter(([url]) => String(url).includes("/registry_intake_form")).length;

    const [first, second] = await Promise.all([loadIntakeForm("livestock", "form-1"), loadIntakeForm("livestock", "form-1")]);
    expect(second).toBe(first);
    expect(first.form.sections).toHaveLength(3);
    expect(formCalls()).toBe(1);
    // The form is read by the form_id picked from GET /get_all_intake_forms, with its survey's form_name.
    expect(String(fetchMock.mock.calls[0][0])).toBe("/v1/da-services/registry_intake_form?form_id=form-1&form_name=livestock");
    // The form alone is read: no dropdown list is asked for until a step that needs it is shown.
    expect(fetchMock.mock.calls).toHaveLength(1);

    // A finished read is reused for 15 seconds (authRequest's GET_SHARE_MS); after that the form is read again.
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(Date.now() + 16_000);
      await loadIntakeForm("livestock", "form-1");
      expect(formCalls()).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
