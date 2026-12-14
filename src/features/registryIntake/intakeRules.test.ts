import { describe, expect, it } from "vitest";
import type { IntakeCatalogs } from "./catalogs";
import { readIntakeForm } from "./form";
import { buildSectionRecords, changeField, deriveValues, displayValue, fieldChoices, isFieldRequired, isFieldVisible, lockedGeoPatch, multiValue, multiValues, pickerChoices, validateIntake, type IntakeValues } from "./rules";

// Shapes from GET /registry_intake_form?form_name=livestock (development, 2026-12-10), shortened.
const OWN = "reg-own";
const ANIMAL_REG = "reg-animal";
const VITAL_REG = "reg-vital";
const ANIMALS = "animals";
const VITAL = "vital";

const catalog = (attribute: string, valueKey = "value_id") => ({ type: "api", service: "attributes", params: { attribute_id: attribute }, labelKey: "value_display", valueKey });
const show = (field: string, operator: string, value?: unknown) => ({ action: "show", condition: { field, operator, ...(value === undefined ? {} : { value }) } });
const require = (field: string, operator: string, value?: unknown) => ({ action: "require", condition: { field, operator, ...(value === undefined ? {} : { value }) } });
const table = (registerId: string, columns: unknown[]) => ({ panels: [{ widgets: [{ widget: "dialog-table", "widget-data-path": `${registerId}.records`, "widget-data-columns": columns }] }] });

const ANSWER = {
  register_id: OWN,
  form_id: "form-1",
  intake_form: {
    tabs: [
      {
        sections: [
          {
            section_id: ANIMALS,
            section_register_id: ANIMAL_REG,
            section_order: 1,
            is_list: true,
            section_ui_schema: table(ANIMAL_REG, [
              { widget: "text", "column-key": "ear_tag_id", "widget-label": "Ear tag", "widget-data-path": "ear_tag_id" },
              { widget: "select", "column-key": "gender", "widget-label": "Sex", "widget-data-path": "gender", "widget-data-source": catalog("LIVESTOCK_SEX", "value_code") },
              { widget: "select", "column-key": "health_status", "widget-label": "Health status", "widget-data-path": "health_status", "widget-data-source": catalog("LIVESTOCK_HEALTH_STATUS", "value_code") },
            ]),
          },
          {
            section_id: VITAL,
            section_register_id: VITAL_REG,
            section_order: 2,
            is_list: true,
            section_ui_schema: table(VITAL_REG, [
              {
                widget: "oan-animal-picker",
                "column-key": "ear_tag_id",
                "widget-label": "Ear tag / secondary identifier",
                "widget-data-path": "ear_tag_id",
                "widget-autofill": { fields: { gender: "gender" }, matchField: "ear_tag_id", sourceSectionId: ANIMALS },
                "widget-option-filter": [
                  { field: "health_status", value: ["DECEASED"], operator: "notIn" },
                  { when: { field: "event_type", value: "BIRTH", operator: "equals" }, field: "gender", value: ["SEX_FEMALE", "FEMALE"], operator: "in" },
                ],
              },
              { widget: "select", "column-key": "event_type", "widget-label": "Event type", "widget-data-path": "event_type", "widget-data-source": catalog("LIVESTOCK_VITAL_EVENT_TYPE", "value_code") },
              {
                widget: "multi-select",
                "column-key": "disease_type",
                "widget-label": "Disease / diagnosis",
                "widget-data-path": "disease_type",
                "widget-data-source": catalog("LIVESTOCK_DISEASE"),
                "widget-data-options": { actions: [show("event_type", "equals", "DISEASE"), require("event_type", "equals", "DISEASE")] },
              },
            ]),
          },
        ],
      },
    ],
  },
};

const form = readIntakeForm(ANSWER);
const vital = form.sections.find((s) => s.id === VITAL)!;
const field = (name: string) => vital.fields.find((f) => f.name === name)!;

const value = (id: string, code: string, name: string) => ({ id, code, name, attributes: {} });
const catalogs: IntakeCatalogs = {
  LIVESTOCK_DISEASE: [value("d-fmd", "FMD", "Foot and mouth"), value("d-lsd", "LSD", "Lumpy skin"), value("d-ppr", "PPR", "Peste des petits")],
  LIVESTOCK_SEX: [value("s-m", "SEX_MALE", "Male"), value("s-f", "SEX_FEMALE", "Female")],
};

const herd: IntakeValues = {
  [ANIMALS]: [
    { ear_tag_id: "ET0000000001", gender: "SEX_MALE", health_status: "HEALTHY" },
    { ear_tag_id: "ET0000000002", gender: "SEX_FEMALE", health_status: "HEALTHY" },
    { ear_tag_id: "ET0000000003", gender: "SEX_FEMALE", health_status: "DECEASED" },
  ],
  [VITAL]: [],
};
const offered = (row: Record<string, string>) => pickerChoices(form, vital, field("ear_tag_id"), herd, catalogs, row).map((c) => c.value);

describe("multi-select", () => {
  it("is read as a field, with its list, and shown and required by its rules", () => {
    const disease = field("disease_type");
    expect(disease.kind).toBe("multi");
    expect(disease.catalog).toMatchObject({ attribute: "LIVESTOCK_DISEASE", valueKey: "value_id" });
    expect(isFieldVisible(disease, { event_type: "MORTALITY" })).toBe(false);
    expect(isFieldVisible(disease, { event_type: "DISEASE" })).toBe(true);
    expect(isFieldRequired(disease, { event_type: "DISEASE" })).toBe(true);
  });

  it("keeps the values as a list in the row and reads an older single value as one", () => {
    expect(multiValue([])).toBe("");
    expect(multiValues(multiValue(["d-fmd", "d-lsd"]))).toEqual(["d-fmd", "d-lsd"]);
    expect(multiValues("d-fmd")).toEqual(["d-fmd"]);
    expect(multiValues("")).toEqual([]);
  });

  it("offers the list, shows the names and keeps a value the list no longer has", () => {
    const disease = field("disease_type");
    expect(fieldChoices(vital, disease, { disease_type: "" }, catalogs).map((c) => c.value)).toEqual(["FMD", "LSD", "PPR"]);
    expect(fieldChoices(vital, disease, { disease_type: multiValue(["gone"]) }, catalogs)[0]).toEqual({ value: "gone", label: "gone" });
    expect(displayValue(disease, multiValue(["d-fmd", "d-ppr"]), catalogs)).toBe("Foot and mouth, Peste des petits");
  });

  it("is required for a DISEASE event and sent to the registry as an array", () => {
    const values: IntakeValues = { ...herd, [VITAL]: [{ ear_tag_id: "ET0000000001", event_type: "DISEASE", disease_type: "" }] };
    expect(validateIntake(form, values, VITAL)[`${VITAL}.0.disease_type`]).toBe("Disease / diagnosis is required.");

    const filled = [{ ear_tag_id: "ET0000000001", event_type: "DISEASE", disease_type: multiValue(["d-fmd", "d-lsd"]) }];
    expect(validateIntake(form, { ...herd, [VITAL]: filled }, VITAL)).toEqual({});
    expect(buildSectionRecords(form, vital, filled)[0]).toMatchObject({ disease_type: ["d-fmd", "d-lsd"] });
  });

  it("is not sent for an event that does not show it", () => {
    const rows = [{ ear_tag_id: "ET0000000001", event_type: "MORTALITY", disease_type: multiValue(["d-fmd"]) }];
    expect(buildSectionRecords(form, vital, rows)[0]).not.toHaveProperty("disease_type");
  });
});

describe("an animal picker filter with `when`", () => {
  it("is read with its condition", () => {
    expect(field("ear_tag_id").optionFilter[1]).toEqual({
      field: "gender",
      operator: "in",
      value: ["SEX_FEMALE", "FEMALE"],
      when: { field: "event_type", operator: "equals", value: "BIRTH" },
    });
  });

  it("offers females only for a BIRTH, and every living animal for any other event", () => {
    expect(offered({ event_type: "BIRTH" })).toEqual(["ET0000000002"]);
    expect(offered({ event_type: "MORTALITY" })).toEqual(["ET0000000001", "ET0000000002"]);
    expect(offered({})).toEqual(["ET0000000001", "ET0000000002"]);
  });

  it("refuses a male picked before the event was changed to BIRTH", () => {
    const values: IntakeValues = { ...herd, [VITAL]: [{ ear_tag_id: "ET0000000001", event_type: "BIRTH" }] };
    expect(validateIntake(form, values, VITAL, { catalogs })[`${VITAL}.0.ear_tag_id`]).toMatch(/cannot be used here any more/);
    const mortality: IntakeValues = { ...herd, [VITAL]: [{ ear_tag_id: "ET0000000001", event_type: "MORTALITY" }] };
    expect(validateIntake(form, mortality, VITAL, { catalogs })).toEqual({});
  });

  it("still applies a filter without `when` to every event", () => {
    expect(offered({ event_type: "MORTALITY" })).not.toContain("ET0000000003");
  });
});

describe("the place picker and GET /me (lockedGeoPatch)", () => {
  const all = {
    region: { code: "ET01", name: "Tigray" },
    zone: { code: "ET0101", name: "North Western" },
    woreda: { code: "ET010108", name: "Shire Endaslasie town" },
    kebele: { code: "ET01010805", name: "Lekatit" },
  };

  it("fills every level and the field's value for a DA whose /me gives the Kebele", () => {
    expect(lockedGeoPatch(all, {}, "geo_lowest_level_value_id")).toEqual({
      "@region": "ET01",
      "@region:name": "Tigray",
      "@zone": "ET0101",
      "@zone:name": "North Western",
      "@woreda": "ET010108",
      "@woreda:name": "Shire Endaslasie town",
      "@kebele": "ET01010805",
      "@kebele:name": "Lekatit",
      geo_lowest_level_value_id: "ET01010805",
    });
  });

  it("changes nothing once the row holds the user's own area", () => {
    const row = lockedGeoPatch(all, {}, "geo")!;
    expect(lockedGeoPatch(all, row, "geo")).toBeNull();
  });

  it("leaves the Kebele to pick when /me stops at the Woreda, and keeps one already picked", () => {
    const upToWoreda = { region: all.region, zone: all.zone, woreda: all.woreda };
    const patch = lockedGeoPatch(upToWoreda, {}, "geo")!;
    expect(patch["@woreda"]).toBe("ET010108");
    expect(patch["@kebele"]).toBe("");
    expect(patch.geo).toBe("");
    const picked = { ...patch, "@kebele": "ET01010805", "@kebele:name": "Lekatit", geo: "ET01010805" };
    expect(lockedGeoPatch(upToWoreda, picked, "geo")).toBeNull();
  });

  it("drops a Kebele picked under another Woreda (a draft from before a posting change)", () => {
    const upToWoreda = { region: all.region, zone: all.zone, woreda: all.woreda };
    const old = { "@region": "ET04", "@zone": "ET0401", "@woreda": "ET040101", "@kebele": "ET04010102", geo: "ET04010102" };
    expect(lockedGeoPatch(upToWoreda, old, "geo")).toMatchObject({ "@woreda": "ET010108", "@kebele": "", geo: "" });
  });

  it("does not store a code as the name of a level taken from a code below it", () => {
    const derived = { region: { code: "ET01", name: "ET01" }, woreda: all.woreda };
    expect(lockedGeoPatch(derived, {}, "geo")).toMatchObject({ "@region": "ET01", "@region:name": "" });
  });

  it("locks nothing for a user whose /me gives no area (Admin): every level is picked", () => {
    expect(lockedGeoPatch({}, {}, "geo")).toBeNull();
  });
});

describe("widget-filter-by", () => {
  const filterForm = (fallback?: string) =>
    readIntakeForm({
      register_id: OWN,
      form_id: "form-2",
      intake_form: {
        tabs: [
          {
            sections: [
              {
                section_id: ANIMALS,
                section_register_id: ANIMAL_REG,
                is_list: true,
                section_ui_schema: table(ANIMAL_REG, [
                  { widget: "select", "column-key": "species", "widget-data-path": "species", "widget-data-source": catalog("LIVESTOCK_SPECIES") },
                  {
                    widget: "select",
                    "column-key": "breed",
                    "widget-data-path": "breed",
                    "widget-filter-by": { attribute: "species", field: "species", ...(fallback ? { fallback } : {}) },
                    "widget-data-source": catalog("LIVESTOCK_BREED"),
                  },
                ]),
              },
            ],
          },
        ],
      },
    });
  const breed = (id: string, species?: string) => ({ id, code: id, name: id, attributes: species ? { species } : {} });
  const lists: IntakeCatalogs = {
    LIVESTOCK_SPECIES: [value("GOAT", "GOAT", "Goat"), value("CATTLE", "CATTLE", "Cattle")],
    LIVESTOCK_BREED: [breed("BREED_GOAT_ABERGELE", "GOAT"), breed("BREED_GOAT_BEGAIT", "GOAT"), breed("BREED_CATTLE_BORAN", "CATTLE"), breed("BREED_LOCAL")],
  };
  const offeredBy = (fallback: string | undefined, row: Record<string, string>, from: IntakeCatalogs = lists) => {
    const f = filterForm(fallback);
    const s = f.sections[0];
    return fieldChoices(s, s.fields.find((x) => x.name === "breed")!, row, from).map((c) => c.value);
  };

  it("with the other field picked, offers only the values whose attribute is that value", () => {
    expect(offeredBy(undefined, { species: "GOAT" })).toEqual(["BREED_GOAT_ABERGELE", "BREED_GOAT_BEGAIT"]);
    expect(offeredBy("unattributed", { species: "GOAT" })).toEqual(["BREED_GOAT_ABERGELE", "BREED_GOAT_BEGAIT"]);
    expect(offeredBy("unattributed", { species: "CATTLE" })).toEqual(["BREED_CATTLE_BORAN"]);
  });

  it("with the other field empty, offers only the values without the attribute when fallback is unattributed", () => {
    expect(offeredBy("unattributed", {})).toEqual(["BREED_LOCAL"]);
    expect(offeredBy("unattributed", { species: "" })).toEqual(["BREED_LOCAL"]);
  });

  it("with the other field empty and no fallback, offers nothing", () => {
    expect(offeredBy(undefined, {})).toEqual([]);
  });

  it("offers nothing for a picked value no list value is attributed to", () => {
    const bare: IntakeCatalogs = { ...lists, LIVESTOCK_BREED: [breed("BREED_A"), breed("BREED_B")] };
    expect(offeredBy("unattributed", { species: "GOAT" }, bare)).toEqual([]);
    expect(offeredBy("unattributed", {}, bare)).toEqual(["BREED_A", "BREED_B"]);
  });

  it("treats the other field put back to its Select … option as not chosen, and flags a value picked before", () => {
    const f = filterForm("unattributed");
    // "Select species" is the empty option: the row holds "" for it.
    expect(offeredBy("unattributed", { species: "" })).toEqual(["BREED_LOCAL"]);
    const errorsFor = (row: Record<string, string>) => validateIntake(f, { [ANIMALS]: [row] }, ANIMALS, { catalogs: lists });
    expect(errorsFor({ species: "", breed: "BREED_GOAT_ABERGELE" })[`${ANIMALS}.0.breed`]).toMatch(/cannot be kept while no species is chosen/);
    expect(errorsFor({ species: "", breed: "BREED_LOCAL" })).toEqual({});
    expect(errorsFor({ species: "CATTLE", breed: "BREED_GOAT_ABERGELE" })[`${ANIMALS}.0.breed`]).toMatch(/does not go with the species chosen/);
    expect(errorsFor({ species: "GOAT", breed: "BREED_GOAT_ABERGELE" })).toEqual({});
  });

  it("empties the filtered dropdown when the other field changes to a value it does not go with, or to Select …", () => {
    const sec = filterForm("unattributed").sections[0];
    const change = (row: Record<string, string>, value: string) => changeField(sec, row, "species", value, lists);
    // Species put back to "Select species": a goat breed goes, a breed of no species stays.
    expect(change({ species: "GOAT", breed: "BREED_GOAT_ABERGELE" }, "")).toEqual({ species: "", breed: "" });
    expect(change({ species: "", breed: "BREED_LOCAL" }, "")).toEqual({ species: "" });
    // Another species: the old one's breed goes; picking a species also drops a breed of no species.
    expect(change({ species: "GOAT", breed: "BREED_GOAT_ABERGELE" }, "CATTLE")).toEqual({ species: "CATTLE", breed: "" });
    expect(change({ species: "", breed: "BREED_LOCAL" }, "GOAT")).toEqual({ species: "GOAT", breed: "" });
    // The same species again keeps the breed; a list not read yet empties nothing.
    expect(change({ species: "GOAT", breed: "BREED_GOAT_ABERGELE" }, "GOAT")).toEqual({ species: "GOAT" });
    expect(changeField(sec, { species: "GOAT", breed: "BREED_GOAT_ABERGELE" }, "species", "", {})).toEqual({ species: "" });
  });
});

describe("a rule on a dropdown that stores the value's id", () => {
  // The form's Event type stores value_id ("evt-disease") while the rule names the code ("DISEASE").
  const byId = readIntakeForm(JSON.parse(JSON.stringify(ANSWER), (key, v) => (key === "valueKey" && v === "value_code" ? "value_id" : v)));
  const section = byId.sections.find((s) => s.id === VITAL)!;
  const disease = section.fields.find((f) => f.name === "disease_type")!;
  const lists: IntakeCatalogs = { ...catalogs, LIVESTOCK_VITAL_EVENT_TYPE: [value("evt-disease", "DISEASE", "Disease"), value("evt-birth", "BIRTH", "Birth")] };
  const rowOf = (row: Record<string, string>) => deriveValues(byId, { ...herd, [VITAL]: [row] }, lists)[VITAL][0];

  it("reads the stored id by its code, so the field shows and is required", () => {
    expect(section.fields.find((f) => f.name === "event_type")!.catalog?.valueKey).toBe("value_id");
    const row = rowOf({ ear_tag_id: "ET0000000001", event_type: "evt-disease" });
    expect(isFieldVisible(disease, row)).toBe(true);
    expect(isFieldRequired(disease, row)).toBe(true);
    expect(isFieldVisible(disease, rowOf({ ear_tag_id: "ET0000000001", event_type: "evt-birth" }))).toBe(false);
  });

  it("applies a picker filter with `when` by the code too, and never sends the spellings", () => {
    const row = rowOf({ event_type: "evt-birth" });
    expect(pickerChoices(byId, section, section.fields.find((f) => f.name === "ear_tag_id")!, herd, lists, row).map((c) => c.value)).toEqual(["ET0000000002"]);
    const saved = buildSectionRecords(byId, section, [rowOf({ ear_tag_id: "ET0000000001", event_type: "evt-disease", disease_type: multiValue(["d-fmd"]) })])[0];
    expect(Object.keys(saved).some((k) => k.startsWith("@"))).toBe(false);
    // The ids held (a draft from before) are read as their codes, and the codes are sent.
    expect(saved).toMatchObject({ event_type: "DISEASE", disease_type: ["FMD"] });
  });
});

describe("what is sent for a Master Data dropdown", () => {
  it("is the value's get_master_data code, also in a multi-select, and an id held from before is read as its code", () => {
    const lists: IntakeCatalogs = { ...catalogs, LIVESTOCK_VITAL_EVENT_TYPE: [value("LIVESTOCK_VITAL_EVENT_TYPE_DISEASE", "DISEASE", "Disease")] };
    // The screen holds the id (LIVESTOCK_DISEASE is a value_id list); the registry gets the code.
    const held = { ear_tag_id: "ET0000000001", event_type: "LIVESTOCK_VITAL_EVENT_TYPE_DISEASE", disease_type: multiValue(["d-fmd", "d-lsd"]) };
    const row = deriveValues(form, { ...herd, [VITAL]: [held] }, lists)[VITAL][0];
    expect(buildSectionRecords(form, vital, [row], undefined, lists)[0]).toMatchObject({ event_type: "DISEASE", disease_type: ["FMD", "LSD"] });
    // A value the list does not have, or no lists at all, goes as it is held.
    expect(buildSectionRecords(form, vital, [{ ...row, event_type: "GONE" }], undefined, lists)[0]).toMatchObject({ event_type: "GONE" });
    expect(row).toMatchObject({ event_type: "DISEASE", disease_type: multiValue(["FMD", "LSD"]) });
    // A row that was never worked out (no lists) is sent as it is held.
    expect(buildSectionRecords(form, vital, [held])[0]).toMatchObject({ event_type: "LIVESTOCK_VITAL_EVENT_TYPE_DISEASE" });
    expect(Object.keys(buildSectionRecords(form, vital, [row], undefined, lists)[0]).some((k) => k.startsWith("@"))).toBe(false);
  });
});
