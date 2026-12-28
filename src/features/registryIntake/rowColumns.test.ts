import { describe, expect, it } from "vitest";
import { readIntakeForm } from "./form";
import { buildSectionRecords, isFieldVisible, validateIntake } from "./rules";

const number = (key: string, extra: Record<string, unknown> = {}) => ({ "column-key": key, widget: "number", "widget-data-path": key, "widget-label": key, ...extra });
const readOnlyText = (key: string) => ({ "column-key": key, widget: "text", "widget-data-path": key, "widget-label": key, "widget-readonly": true });
const MESSAGE = "Planned crop area ({value} hectares) cannot be greater than Total land area ({max} hectares).";
const mapColumn = {
  "column-key": "crop_map_location",
  "column-visible-in-table": false,
  "oan-row-paths": { latitude: "crop_latitude", longitude: "crop_longitude" },
  widget: "oan-geo-point",
  "widget-label": "Crop location",
};

const formOf = (columns: unknown[]) =>
  readIntakeForm({
    form_id: "f",
    register_id: "own",
    intake_form: {
      tabs: [
        {
          sections: [
            {
              section_id: "planning",
              section_register_id: "plan",
              is_list: true,
              section_ui_schema: { panels: [{ widgets: [{ widget: "dialog-table", "widget-data-path": "plan.records", "widget-data-columns": columns }] }] },
            },
          ],
        },
      ],
    },
  });

// The Crop planned inputs columns of the cropsown planning table (2026-12-27).
const form = formOf([
  { ...number("land_area"), "oan-fill": "land", "widget-readonly": true },
  number("planned_area", { "oan-max-column": "land_area", "oan-max-message": MESSAGE }),
  mapColumn,
  readOnlyText("crop_latitude"),
  readOnlyText("crop_longitude"),
]);
const section = form.sections[0];
const field = (name: string) => section.fields.find((f) => f.name === name)!;
const errorsFor = (row: Record<string, string>) => validateIntake(form, { planning: [row] }, "planning");

describe("oan-max-column", () => {
  it("reads the column and message", () => {
    expect(field("planned_area").maxColumn).toEqual({ column: "land_area", message: MESSAGE });
  });

  it("refuses more than the row's land area, with the form's message", () => {
    expect(errorsFor({ land_area: "2.75", planned_area: "3" })).toEqual({
      "planning.0.planned_area": "Planned crop area (3 hectares) cannot be greater than Total land area (2.75 hectares).",
    });
    expect(errorsFor({ land_area: "2.75", planned_area: "2.75" })).toEqual({});
  });

  it("checks nothing while the land area is empty", () => {
    expect(errorsFor({ planned_area: "30" })).toEqual({});
  });
});

describe("oan-row-paths", () => {
  it("draws the map column as a location button over the row's latitude and longitude columns", () => {
    const point = field("crop_map_location");
    expect(point).toMatchObject({ kind: "point", stored: false, hidden: false, point: { latitude: "crop_latitude", longitude: "crop_longitude" } });
    expect(isFieldVisible(point, {})).toBe(true);
    expect(field("crop_latitude").fill).toBe("point");
  });

  it("saves the coordinates it writes, although their columns are read-only", () => {
    expect(buildSectionRecords(form, section, [{ planned_area: "1", crop_latitude: "9.030000", crop_longitude: "38.740000" }])).toEqual([
      { planned_area: 1, crop_latitude: "9.030000", crop_longitude: "38.740000" },
    ]);
  });

  it("falls back to the two coordinates as numbers when the table has no such columns", () => {
    const alone = formOf([mapColumn]).sections[0].fields;
    expect(alone.map((f) => [f.name, f.kind])).toEqual([
      ["crop_latitude", "number"],
      ["crop_longitude", "number"],
    ]);
  });
});

describe("rules naming their field by data path", () => {
  // The farmer lookup of the cropsown form: Farmer ID or FAN, each required only while the other is empty.
  const either = (key: string, other: string) => ({
    widget: "text",
    "widget-data-path": `reg.${key}`,
    "widget-label": key,
    "widget-data-options": { actions: [{ action: "require", condition: { field: `reg.${other}`, operator: "empty" } }] },
  });
  const lookup = readIntakeForm({
    form_id: "f",
    register_id: "reg",
    intake_form: { tabs: [{ sections: [{ section_id: "lookup", section_register_id: "reg", section_ui_schema: { panels: [{ widgets: [either("farmer_id", "fayda_fan_id"), either("fayda_fan_id", "farmer_id")] }] } }] }] },
  });

  it("reads the field by its name, so one of the two is enough", () => {
    expect(lookup.sections[0].fields[1].rules[0].condition.field).toBe("farmer_id");
    expect(validateIntake(lookup, { lookup: [{ farmer_id: "FR-6095127685" }] })).toEqual({});
    expect(Object.keys(validateIntake(lookup, { lookup: [{}] }))).toEqual(["lookup.0.farmer_id", "lookup.0.fayda_fan_id"]);
  });
});
