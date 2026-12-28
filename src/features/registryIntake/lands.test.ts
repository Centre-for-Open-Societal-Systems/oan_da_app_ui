import { describe, expect, it } from "vitest";
import { formatDisplayDate } from "@/components/ui/DatePicker";
import { readCatalogRows } from "./catalogs";
import { readIntakeForm } from "./form";
import { formHasLandPicker, landPatch, type IntakeLand } from "./lands";
import { buildSectionRecords } from "./rules";

const OWN = "6b06a95a";
const PLAN = "0c0343ca";

const geo = (field: string, parent: string) => ({
  "column-key": field,
  "oan-fill": "land",
  ...(parent === "ET" ? {} : { "oan-parent-column": parent }),
  widget: "select",
  "widget-data-path": field,
  "widget-data-source": { endpoint: "geo-level-values", labelKey: "name", method: "POST", params: { data_type: "geo", field_name: field, parent }, service: "get_master_data", type: "api", valueKey: "id" },
  "widget-label": field,
  "widget-readonly": true,
});

// The Crop Planning table of GET /registry_intake_form?form_name=cropsown (2026-12-27), shortened.
const ANSWER = {
  form_id: "form-crop",
  register_id: OWN,
  intake_form: {
    form_id: "form-crop",
    register_id: OWN,
    tabs: [
      {
        sections: [
          {
            section_id: "planning",
            section_register_id: PLAN,
            is_list: true,
            section_ui_schema: {
              "section-title": "Crop Planning Details",
              panels: [
                {
                  widgets: [
                    {
                      widget: "dialog-table",
                      "widget-data-path": `${PLAN}.records`,
                      "widget-data-columns": [
                        { "column-key": "land_id", "oan-land-picker": true, widget: "text", "widget-data-path": "land_id", "widget-label": "Land ID", "widget-required": true },
                        {
                          "column-key": "is_plot_not_registered",
                          "oan-fill": "registered",
                          widget: "select",
                          "widget-data-path": "is_plot_not_registered",
                          "widget-data-source": { type: "static", options: [{ label: "Yes", value: false }, { label: "No", value: true }] },
                          "widget-label": "Is plot registered?",
                          "widget-readonly": true,
                        },
                        { "column-key": "land_area", "oan-fill": "land", widget: "number", "widget-data-path": "land_area", "widget-label": "Total land area", "widget-readonly": true },
                        {
                          "column-key": "ownership_type",
                          "oan-fill": "land",
                          widget: "select",
                          "widget-data-path": "ownership_type",
                          "widget-data-source": { endpoint: "values", method: "POST", params: { attribute_id: "LAND_OWNERSHIP_TYPE", data_type: "attribute" }, service: "get_master_data", type: "api", valueKey: "value_id" },
                          "widget-label": "Ownership Type",
                          "widget-readonly": true,
                        },
                        geo("region", "ET"),
                        geo("kebele", "region"),
                        {
                          "column-key": "start_gc",
                          widget: "date",
                          "widget-data-format": { calendar: "gregory", dateFormat: "DD/MM/YYYY", inputMethod: "picker" },
                          "widget-data-options": { minDate: "1900-01-01" },
                          "widget-data-path": "start_gc",
                          "widget-label": "Start date",
                        },
                        { "column-key": "commodity", widget: "text", "widget-data-path": "commodity", "widget-label": "Crop" },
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

const form = readIntakeForm(ANSWER);
const section = form.sections[0];
const field = (name: string) => section.fields.find((f) => f.name === name)!;

const PLOT: IntakeLand = {
  id: "0065cd98",
  label: "Plot 1 · Grazing · 1 ha",
  values: { land_area: "1", ownership_type: "OWNER", region: "ET04", kebele: "ET04010101", soil_fertility_type: "SF_HIGH" },
};

describe("readIntakeForm: OAN land and date keys", () => {
  it("reads oan-land-picker, oan-fill and dateFormat", () => {
    expect(field("land_id").landPicker).toBe(true);
    expect(field("land_area").fill).toBe("land");
    expect(field("is_plot_not_registered").fill).toBe("registered");
    expect(field("start_gc").dateFormat).toBe("DD/MM/YYYY");
    expect(field("start_gc").minDate).toBe("1900-01-01");
    expect(field("commodity").landPicker).toBeUndefined();
    expect(formHasLandPicker(form)).toBe(true);
  });
});

describe("landPatch", () => {
  it("fills the land columns from the plot picked and marks it registered", () => {
    expect(landPatch(section, field("land_id"), PLOT)).toEqual({
      land_id: "0065cd98",
      is_plot_not_registered: "false",
      land_area: "1",
      ownership_type: "OWNER",
      region: "ET04",
      kebele: "ET04010101",
    });
  });

  it("empties every column it fills when no plot is picked", () => {
    expect(landPatch(section, field("land_id"), null)).toEqual({ land_id: "", is_plot_not_registered: "", land_area: "", ownership_type: "", region: "", kebele: "" });
  });
});

describe("buildSectionRecords with a picked plot", () => {
  it("sends the filled read-only columns: codes for dropdowns, the registered flag as a boolean", () => {
    const row = { ...landPatch(section, field("land_id"), PLOT), start_gc: "2026-12-27", commodity: "Teff" };
    const catalogs = { LAND_OWNERSHIP_TYPE: readCatalogRows([{ id: "LAND_OWNERSHIP_TYPE_OWNER", code: "OWNER", name: "Owner" }]) };
    expect(buildSectionRecords(form, section, [row], undefined, catalogs)).toEqual([
      { land_id: "0065cd98", is_plot_not_registered: false, land_area: 1, ownership_type: "OWNER", region: "ET04", kebele: "ET04010101", start_gc: "2026-12-27", commodity: "Teff" },
    ]);
  });
});

describe("formatDisplayDate", () => {
  it("shows a date in the form's dateFormat, and as before without one", () => {
    expect(formatDisplayDate("2026-12-27", "DD/MM/YYYY")).toBe("27/12/2026");
    expect(formatDisplayDate("2026-03-05", "YYYY-MM-DD")).toBe("2026-03-05");
    expect(formatDisplayDate("2026-12-27")).toBe("27 Dec 2026");
  });
});
