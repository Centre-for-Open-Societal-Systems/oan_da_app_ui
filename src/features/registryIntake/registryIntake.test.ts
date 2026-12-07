import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetMasterData } from "@/features/masterData";
import { useAuthStore } from "@/store/useAuthStore";
import { loadIntakeCatalogs, readCatalogRows, type IntakeCatalogs } from "./catalogs";
import { catalogAttributes, readIntakeForm, sectionAttributes } from "./form";
import { loadSubjectRecords, prefillValues, readSubjectRecords, type RegistryRecord } from "./prefill";
import { ageFrom, buildSectionRecords, deriveValues, emptyValues, fieldChoices, fieldId, isFieldRequired, isFieldVisible, pickerAccepts, validateIntake, type IntakeValues } from "./rules";
import { submitIntake, type IntakeProgress } from "./submit";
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
    expect(field(ANIMALS, "gender").catalog).toEqual({ attribute: "SEX", valueKey: "value_code" });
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
    expect(choices("breed", { species: "CATTLE" })).toEqual(["BREED_LOCAL", "BREED_BORAN"]);
    expect(choices("breed", {})).toEqual(["BREED_LOCAL", "BREED_BORAN", "BREED_SASSO"]);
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

  it("leaves a list as it is when its rows carry nothing to narrow by", () => {
    const bare: IntakeCatalogs = { ...CATALOGS, BREED: readCatalogRows([row("BREED_LOCAL", "Local"), row("BREED_BORAN", "Boran")]), SPECIES: readCatalogRows([row("CATTLE", "Cattle")]) };
    expect(fieldChoices(section(ANIMALS), field(ANIMALS, "breed"), { species: "CATTLE" }, bare).map((c) => c.value)).toEqual(["BREED_LOCAL", "BREED_BORAN"]);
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

describe("starting from what the registry already holds about the subject", () => {
  const chain = {
    lowest_level_value_id: "ET04010101",
    hierarchy: [
      { level: "region", level_value_id: "ET04", level_value_mnemonic: "Oromia" },
      { level: "zone", level_value_id: "ET0401", level_value_mnemonic: "West Wellega" },
      { level: "woreda", level_value_id: "ET040101", level_value_mnemonic: "Mana Sibu" },
      { level: "kebele", level_value_id: "ET04010101", level_value_mnemonic: "Bengua 01" },
    ],
  };
  const rows: RegistryRecord[] = [
    { kind: "record", register_id: OWN, internal_record_id: "H-old", farmer_id: "FR-0000000001", latitude: 1, last_approved_at: "2026-01-01T10:00:00" },
    { kind: "record", register_id: OWN, internal_record_id: "H", farmer_id: "FR-0000000001", farmer_name: "Bekele", geo_code_hierarchy_json: chain, latitude: 7.29, a_column_the_form_does_not_have: "x", last_approved_at: "2026-11-02T10:34:00" },
    { kind: "record", register_id: ANIMAL_REG, link_internal_record_id: "H", ear_tag_id: "ET1", species: "CATTLE", age: "5 years", health_status: "HEALTHY" },
    { kind: "record", register_id: ANIMAL_REG, link_internal_record_id: "H", secondary_identifier: "FLOCK-1", species: "POULTRY", health_status: "HEALTHY" },
    { kind: "record", register_id: ANIMAL_REG, link_internal_record_id: "H", ear_tag_id: "ET2", species: "CATTLE", health_status: "DECEASED" },
    { kind: "submission", submission_id: "S", last_updated_at: "2026-11-20T09:00:00", sections: [{ section_id: HOLDING, records: [{ farmer_id: "FR-0000000001", longitude: 40.5 }] }] },
  ];

  it("sorts the rows out by the live form's registers and starts from the newest own-register row", () => {
    const about = readSubjectRecords(form, rows);
    expect(about).toMatchObject({ records: 2, submissions: 1 });
    expect(about.latest?.internal_record_id).toBe("H");
    expect(about.registered[ANIMALS].map((r) => r.ear_tag_id ?? r.secondary_identifier)).toEqual(["ET1", "FLOCK-1", "ET2"]);
    expect(about.registered[EVENTS]).toBeUndefined();
  });

  it("fills each one-row section field by field from the row, with the whole place chain, and nothing else", () => {
    const values = prefillValues(form, readSubjectRecords(form, rows).latest);
    expect(values).toEqual({
      [HOLDING]: [
        {
          farmer_id: "FR-0000000001",
          geo_lowest_level_value_id: "ET04010101",
          "@region": "ET04",
          "@region:name": "Oromia",
          "@zone": "ET0401",
          "@zone:name": "West Wellega",
          "@woreda": "ET040101",
          "@woreda:name": "Mana Sibu",
          "@kebele": "ET04010101",
          "@kebele:name": "Bengua 01",
          latitude: "7.29",
        },
      ],
    });
    // The values it starts from are ones the form accepts.
    expect(validateIntake(form, deriveValues(form, { ...emptyValues(form), ...values, [ANIMALS]: [cow] }, CATALOGS))).toEqual({});
  });

  it("starts from the newest submission when nothing is on the register yet, and from nothing for a new subject", () => {
    const about = readSubjectRecords(form, rows.filter((r) => r.kind === "submission"));
    expect(about).toMatchObject({ records: 0, submissions: 1, registered: {} });
    expect(prefillValues(form, about.latest)).toEqual({ [HOLDING]: [{ farmer_id: "FR-0000000001", longitude: "40.5" }] });
    expect(readSubjectRecords(form, []).latest).toBeNull();
    expect(prefillValues(form, null)).toEqual({});
  });

  it("does not offer a registered animal whose species the list no longer has", () => {
    const picker = field(EVENTS, "ear_tag_id");
    expect(pickerAccepts(section(EVENTS), picker, { ear_tag_id: "ET1", species: "CATTLE" }, CATALOGS)).toBe(true);
    expect(pickerAccepts(section(EVENTS), picker, { ear_tag_id: "ET7", species: "EQUINES" }, CATALOGS)).toBe(false);
    // An animal entered without a species yet, and a list that could not be read, rule nothing out.
    expect(pickerAccepts(section(EVENTS), picker, { ear_tag_id: "ET8" }, CATALOGS)).toBe(true);
    expect(pickerAccepts(section(EVENTS), picker, { ear_tag_id: "ET7", species: "EQUINES" }, {})).toBe(true);
  });

  it("refuses a row whose picker holds an animal the form no longer offers", () => {
    const registered = { [ANIMALS]: [{ ear_tag_id: "ET7", species: "EQUINES", health_status: "HEALTHY" }] };
    const offered = { catalogs: CATALOGS, registered };
    const stale = deriveValues(form, { ...filled(), [EVENTS]: [{ ear_tag_id: "ET7", event_type: "RECOVERY" }] }, CATALOGS, registered);
    expect(validateIntake(form, stale, undefined, offered)).toEqual({
      [fieldId(EVENTS, 0, "ear_tag_id")]: 'Animal: "ET7" cannot be used here any more. Choose another from the list.',
    });
    // The animal of this form is offered, so the same row naming it passes.
    const fine = deriveValues(form, { ...filled(), [EVENTS]: [{ ear_tag_id: "ET0000000001", event_type: "RECOVERY" }] }, CATALOGS, registered);
    expect(validateIntake(form, fine, undefined, offered)).toEqual({});
  });

  it("lets a picker name an animal already on the register and copies its species, not its age", () => {
    const { registered } = readSubjectRecords(form, rows);
    const values = deriveValues(form, { ...filled(), [ANIMALS]: [], [EVENTS]: [{ ear_tag_id: "ET1", event_type: "DISEASE", disease_type: "FMD", is_notifiable: "false" }] }, CATALOGS, registered);
    expect(values[EVENTS][0]).toMatchObject({ species: "CATTLE", age: "5 years" });
    expect(buildSectionRecords(form, section(EVENTS), values[EVENTS], "row-1")).toEqual([
      { ear_tag_id: "ET1", species: "CATTLE", event_type: "DISEASE", disease_type: "FMD", is_notifiable: false, link_internal_record_id: "row-1" },
    ]);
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

    const done = await submitIntake("livestock", form, deriveValues(form, filled(), CATALOGS), null, (p) => steps.push(p));

    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      "/v1/da-services/registry_intake_form",
      "/v1/da-services/registry_intake_form",
      "/v1/da-services/registry_intake_form",
      "/v1/da-services/registry_intake_form/finalize",
    ]);
    expect(bodyOf(0)).toMatchObject({ form_name: "livestock", submission_id: null, section_id: HOLDING, section_register_id: OWN });
    expect(bodyOf(1)).toMatchObject({ submission_id: "sub-1", section_id: ANIMALS, section_register_id: ANIMAL_REG });
    expect(bodyOf(1).section_payload[0].link_internal_record_id).toBe("row-1");
    expect(bodyOf(2).section_payload[0]).toMatchObject({ species: "CATTLE", link_internal_record_id: "row-1" });
    expect(bodyOf(3)).toEqual({ form_name: "livestock", submission_id: "sub-1" });
    expect(steps.map((s) => s.saved)).toEqual([[HOLDING], [HOLDING, ANIMALS], [HOLDING, ANIMALS, EVENTS]]);
    expect(done).toMatchObject({ submissionId: "sub-1", subjectRecordId: "row-1", reference: "APP-7" });
  });

  it("links to the row the newest save of the form's own register answered with, not one it held before", async () => {
    fetchMock.mockImplementation(async (input) => (String(input).endsWith("/finalize") ? json({ status: "success", data: { submission_id: "sub-1" } }) : json(saved)));
    const progress = { submissionId: "sub-1", subjectRecordId: "an-earlier-row", saved: [] };

    const done = await submitIntake("livestock", form, deriveValues(form, filled(), CATALOGS), progress, () => {});

    expect(bodyOf(1).section_payload[0].link_internal_record_id).toBe("row-1");
    expect(done.subjectRecordId).toBe("row-1");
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

    await submitIntake("livestock", split, { who: [{ farmer_id: "FR-1" }], by: [{ surveyor_name: "Abebe" }], kids: [{ tag: "T1" }] }, null, () => {});

    expect(bodyOf(0)).toMatchObject({ section_id: "who", submission_id: null, section_payload: [{ farmer_id: "FR-1", surveyor_name: "Abebe" }] });
    expect(bodyOf(0).section_payload[0]).not.toHaveProperty("internal_record_id");
    expect(bodyOf(1)).toMatchObject({ section_id: "by", submission_id: "sub-1", section_payload: [{ farmer_id: "FR-1", surveyor_name: "Abebe", internal_record_id: "row-A" }] });
    expect(bodyOf(2)).toMatchObject({ section_id: "kids", section_payload: [{ tag: "T1", link_internal_record_id: "row-A" }] });
  });

  it("reads the subject's records through the form's own routes, keeping only the records that name them", async () => {
    const hits = [
      { internal_record_id: "H", display_fields: [{ field_name: "farmer_id", value: "FR-0000000001" }] },
      { internal_record_id: "OTHER", display_fields: [{ field_name: "farmer_id", value: "FR-0000000009" }] },
      { internal_record_id: "UNSAID" },
    ];
    const ownRows: Record<string, unknown[]> = { H: [{ internal_record_id: "H", farmer_id: "FR-0000000001", farmer_name: "Bekele" }], UNSAID: [{ internal_record_id: "UNSAID", farmer_id: "FR-0000000009" }] };
    fetchMock.mockImplementation(async (input) => {
      const url = new URL(String(input), "http://x");
      if (url.pathname.endsWith("/search")) return json({ status: "success", data: hits });
      const subject = url.searchParams.get("subject_record_id") ?? "";
      const rows = url.searchParams.get("section_register_id") === OWN ? (ownRows[subject] ?? []) : [{ ear_tag_id: "ET1", species: "CATTLE", link_internal_record_id: subject }];
      return json({ status: "success", data: rows });
    });

    const rows = await loadSubjectRecords("livestock", form, "farmer_id", "FR-0000000001");
    const urls = fetchMock.mock.calls.map(([url]) => String(url));

    expect(urls[0]).toBe("/v1/da-services/registry_intake_form/search?form_name=livestock&search_text=FR-0000000001");
    // The hit of another farmer is not read at all; the one that does not say whose it is is read and then left out.
    expect(urls.filter((u) => u.includes("subject_record_id=OTHER"))).toEqual([]);
    expect(urls).toContain(`/v1/da-services/registry_intake_form/section_records?form_name=livestock&subject_record_id=H&section_register_id=${ANIMAL_REG}`);
    expect(urls.filter((u) => u.includes("subject_record_id=UNSAID"))).toHaveLength(1);
    expect(rows).toEqual([
      { internal_record_id: "H", farmer_id: "FR-0000000001", farmer_name: "Bekele", kind: "record", register_id: OWN },
      { ear_tag_id: "ET1", species: "CATTLE", link_internal_record_id: "H", kind: "record", register_id: ANIMAL_REG },
    ]);
    expect(readSubjectRecords(form, rows)).toMatchObject({ records: 1, registered: { [ANIMALS]: [{ ear_tag_id: "ET1", species: "CATTLE" }] } });
  });

  it("does not save a section twice on a retry", async () => {
    fetchMock.mockImplementation(async (input) => (String(input).endsWith("/finalize") ? json({ status: "success", data: { submission_id: "sub-1" } }) : json(saved)));
    const progress = { submissionId: "sub-1", subjectRecordId: "row-1", saved: [HOLDING, ANIMALS] };

    await submitIntake("livestock", form, deriveValues(form, filled(), CATALOGS), progress, () => {});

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

  it("shares one read of the form between two screens that ask at the same time, and reads again afterwards", async () => {
    fetchMock.mockImplementation(async (input) => (String(input).includes("/registry_intake_form") ? json({ status: "success", data: ANSWER }) : json({ status: "success", data: [] })));
    const formCalls = () => fetchMock.mock.calls.filter(([url]) => String(url).includes("/registry_intake_form")).length;

    const [first, second] = await Promise.all([loadIntakeForm("livestock"), loadIntakeForm("livestock")]);
    expect(second).toBe(first);
    expect(first.form.sections).toHaveLength(3);
    expect(formCalls()).toBe(1);
    // The form alone is read: no dropdown list is asked for until a step that needs it is shown.
    expect(fetchMock.mock.calls).toHaveLength(1);

    await loadIntakeForm("livestock");
    expect(formCalls()).toBe(2);
  });
});
