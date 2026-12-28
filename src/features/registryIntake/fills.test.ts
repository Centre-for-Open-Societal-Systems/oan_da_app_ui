import { describe, expect, it } from "vitest";
import { readCatalogRows } from "./catalogs";
import { newRowValues, seasonDatesPatch, seasonMonthDay, yearOf } from "./fills";
import { readIntakeForm } from "./form";
import type { IntakeValues } from "./rules";

const OWN = "own";
const attr = (id: string) => ({ endpoint: "values", method: "POST", params: { attribute_id: id, data_type: "attribute" }, service: "get_master_data", type: "api", valueKey: "value_id" });
const seasonColumn = {
  "column-key": "season",
  "oan-fill": "season",
  "oan-season-dates": { start: "start_gc", end: "end_gc", year: `${OWN}.crop_year` },
  widget: "select",
  "widget-data-path": "season",
  "widget-data-source": attr("CROP_SEASON"),
  "widget-label": "Season",
};
const date = (key: string) => ({ "column-key": key, "oan-fill": "earlier", widget: "date", "widget-data-path": key, "widget-label": key });
const table = (id: string, register: string, columns: unknown[]) => ({
  section_id: id,
  section_register_id: register,
  is_list: true,
  section_ui_schema: { panels: [{ widgets: [{ widget: "dialog-table", "widget-data-path": `${register}.records`, "widget-data-columns": columns }] }] },
});

// The cropsown form (2026-12-27), shortened: the season step, then the planning and cluster tables.
const form = readIntakeForm({
  form_id: "f",
  register_id: OWN,
  intake_form: {
    tabs: [
      {
        sections: [
          {
            section_id: "season",
            section_register_id: OWN,
            section_order: 1,
            section_ui_schema: {
              panels: [
                {
                  widgets: [
                    { widget: "select", "widget-data-path": `${OWN}.crop_year`, "widget-data-source": attr("CROP_YEAR"), "widget-label": "Crop year" },
                    { widget: "select", "widget-data-path": `${OWN}.production_season`, "widget-data-source": attr("CROP_SEASON"), "widget-label": "Production season" },
                  ],
                },
              ],
            },
          },
          { ...table("planning", "plan", [seasonColumn, date("start_gc"), date("end_gc"), { ...date("plot_category"), widget: "text" }]), section_order: 2 },
          { ...table("cluster", "cluster", [seasonColumn, date("start_gc"), date("end_gc")]), section_order: 3 },
        ],
      },
    ],
  },
});
const [, planning, cluster] = form.sections;

const catalogs = {
  CROP_YEAR: readCatalogRows([{ id: "CROP_YEAR_2026", code: "2026", name: "2026" }]),
  CROP_SEASON: readCatalogRows([
    { id: "CROP_SEASON_MEHER", code: "MEHER", name: "Meher", start_month: 6, start_day: 1, end_month: 9, end_day: 30 },
    { id: "CROP_SEASON_BEGA", code: "BEGA", name: "Bega", attributes: { start_date: "10-01", end_date: "01-31" } },
    { id: "CROP_SEASON_X", code: "X", name: "No dates" },
  ]),
};

describe("readIntakeForm: oan-season-dates", () => {
  it("names the start, end and year fields", () => {
    expect(planning.fields[0].seasonDates).toEqual({ start: "start_gc", end: "end_gc", year: "crop_year" });
    expect(planning.fields[0].fill).toBe("season");
  });
});

describe("season dates", () => {
  it("reads month and day attributes, or one date", () => {
    expect(seasonMonthDay({ start_month: "June", start_day: "1" }, "start")).toEqual({ month: 6, day: 1 });
    expect(seasonMonthDay({ end_date: "2026-09-30" }, "end")).toEqual({ month: 9, day: 30 });
    expect(seasonMonthDay({ start: "15/10" }, "start")).toEqual({ month: 10, day: 15 });
    expect(seasonMonthDay({}, "start")).toBeUndefined();
  });

  it("reads the year from the year value", () => {
    expect(yearOf(catalogs.CROP_YEAR[0], "CROP_YEAR_2026")).toBe(2026);
    expect(yearOf(undefined, "2025")).toBe(2025);
  });

  it("puts the season's dates in the crop year, a season over the new year ending in the next", () => {
    const values: IntakeValues = { season: [{ crop_year: "CROP_YEAR_2026" }] };
    const field = planning.fields[0];
    expect(seasonDatesPatch(form, values, field, { season: "CROP_SEASON_MEHER" }, catalogs)).toEqual({ start_gc: "2026-06-01", end_gc: "2026-09-30" });
    expect(seasonDatesPatch(form, values, field, { season: "BEGA" }, catalogs)).toEqual({ start_gc: "2026-10-01", end_gc: "2027-01-31" });
    expect(seasonDatesPatch(form, values, field, { season: "CROP_SEASON_X" }, catalogs)).toEqual({});
    expect(seasonDatesPatch(form, { season: [{}] }, field, { season: "CROP_SEASON_MEHER" }, catalogs)).toEqual({});
  });
});

describe("newRowValues", () => {
  it("starts the first planning row with the form's season and its dates", () => {
    const values: IntakeValues = { season: [{ crop_year: "CROP_YEAR_2026", production_season: "CROP_SEASON_MEHER" }], planning: [], cluster: [] };
    expect(newRowValues(form, values, planning, catalogs)).toEqual({ season: "CROP_SEASON_MEHER", start_gc: "2026-06-01", end_gc: "2026-09-30" });
  });

  it("copies the earlier columns from the row above, over the season's dates", () => {
    const values: IntakeValues = {
      season: [{ crop_year: "CROP_YEAR_2026", production_season: "CROP_SEASON_MEHER" }],
      planning: [{ season: "CROP_SEASON_MEHER", start_gc: "2026-06-15", end_gc: "2026-09-20", plot_category: "ANNUAL" }],
    };
    expect(newRowValues(form, values, planning, catalogs)).toEqual({ season: "CROP_SEASON_MEHER", start_gc: "2026-06-15", end_gc: "2026-09-20", plot_category: "ANNUAL" });
  });

  it("starts a later table's first row from the earlier table's first row", () => {
    const values: IntakeValues = {
      season: [{ crop_year: "CROP_YEAR_2026", production_season: "CROP_SEASON_MEHER" }],
      planning: [{ start_gc: "2026-07-01", end_gc: "2026-10-01" }],
      cluster: [],
    };
    expect(newRowValues(form, values, cluster, catalogs)).toEqual({ season: "CROP_SEASON_MEHER", start_gc: "2026-07-01", end_gc: "2026-10-01" });
  });

  it("leaves a column empty when there is nothing to fill it from", () => {
    expect(newRowValues(form, { season: [{}] }, planning, catalogs)).toEqual({});
  });
});
