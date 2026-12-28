import { describe, expect, it } from "vitest";
import { readCatalogRows } from "./catalogs";
import { readIntakeForm } from "./form";
import { attributeFillPatch, changeField, fieldChoices } from "./rules";

const attr = (id: string) => ({ endpoint: "values", method: "POST", params: { attribute_id: id, data_type: "attribute" }, service: "get_master_data", type: "api", valueKey: "value_id" });
const select = (key: string, list: string, extra: Record<string, unknown> = {}) => ({ "column-key": key, widget: "select", "widget-data-path": key, "widget-data-source": attr(list), "widget-label": key, ...extra });
const textColumn = (key: string) => ({ "column-key": key, widget: "text", "widget-data-path": key, "widget-label": key });

// The Crop details columns of the cropsown planning table (2026-12-27).
const form = readIntakeForm({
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
            section_ui_schema: {
              panels: [
                {
                  widgets: [
                    {
                      widget: "dialog-table",
                      "widget-data-path": "plan.records",
                      "widget-data-columns": [
                        select("crop_category", "CROP_CATEGORY"),
                        select("commodity", "CROP_COMMODITY", {
                          "oan-crop-filter": {
                            category: "crop_category",
                            fill: { growth_duration_days: "growth_duration_days", local_name: "local_name", scientific_name: "scientific_name" },
                            fill_if_defined: { cropping_system: "cropping_system" },
                          },
                        }),
                        select("seed_variety", "SEED_VARIETY", { "oan-variety-of": "commodity" }),
                        textColumn("local_name"),
                        textColumn("scientific_name"),
                        { ...textColumn("growth_duration_days"), widget: "number" },
                        select("cropping_system", "CROPPING_SYSTEM"),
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
});
const section = form.sections[0];
const field = (name: string) => section.fields.find((f) => f.name === name)!;

const catalogs = {
  CROP_CATEGORY: readCatalogRows([
    { id: "CROP_CATEGORY_CEREAL", code: "CEREAL", name: "Cereal" },
    { id: "CROP_CATEGORY_PULSE", code: "PULSE", name: "Pulse" },
  ]),
  CROP_COMMODITY: readCatalogRows([
    { id: "C_TEFF", code: "TEFF", name: "Teff", crop_category: "CEREAL", growth_duration_days: 120, local_name: "Teff", scientific_name: "Eragrostis tef", cropping_system: "SOLE" },
    { id: "C_MAIZE", code: "MAIZE", name: "Maize", attributes: { crop_category: "CROP_CATEGORY_CEREAL", growth_duration_days: "150", scientific_name: "Zea mays" } },
    { id: "C_BEAN", code: "BEAN", name: "Haricot bean", crop_category: "Pulse" },
  ]),
  SEED_VARIETY: readCatalogRows([
    { id: "V_QUNCHO", code: "QUNCHO", name: "Quncho", commodity: "TEFF" },
    { id: "V_BH660", code: "BH660", name: "BH-660", parent: "C_MAIZE" },
  ]),
};
const codes = (name: string, row: Record<string, string>) => fieldChoices(section, field(name), row, catalogs).map((c) => c.value);

describe("oan-crop-filter", () => {
  it("offers every crop until a category is picked, then only that category's", () => {
    expect(codes("commodity", {})).toEqual(["TEFF", "MAIZE", "BEAN"]);
    expect(codes("commodity", { crop_category: "CEREAL" })).toEqual(["TEFF", "MAIZE"]);
    expect(codes("commodity", { crop_category: "PULSE" })).toEqual(["BEAN"]);
  });

  it("fills the crop's names and growth days, and the cropping system only when the crop has one", () => {
    expect(changeField(section, { cropping_system: "INTER" }, "commodity", "TEFF", catalogs)).toEqual({
      commodity: "TEFF",
      growth_duration_days: "120",
      local_name: "Teff",
      scientific_name: "Eragrostis tef",
      cropping_system: "SOLE",
    });
    expect(changeField(section, { commodity: "TEFF", cropping_system: "SOLE" }, "commodity", "MAIZE", catalogs)).toEqual({
      commodity: "MAIZE",
      growth_duration_days: "150",
      local_name: "",
      scientific_name: "Zea mays",
    });
  });

  it("writes nothing when the crop list is not read yet", () => {
    expect(attributeFillPatch(field("commodity"), { commodity: "TEFF" }, {})).toEqual({});
  });

  it("empties the crop and its variety when the category no longer offers it", () => {
    expect(changeField(section, { crop_category: "CEREAL", commodity: "TEFF", seed_variety: "QUNCHO" }, "crop_category", "PULSE", catalogs)).toEqual({
      crop_category: "PULSE",
      commodity: "",
      seed_variety: "",
    });
  });
});

describe("oan-variety-of", () => {
  it("offers only the varieties of the crop picked, none before a crop is picked", () => {
    expect(codes("seed_variety", { commodity: "TEFF" })).toEqual(["QUNCHO"]);
    expect(codes("seed_variety", { commodity: "MAIZE" })).toEqual(["BH660"]);
    expect(codes("seed_variety", {})).toEqual([]);
  });

  it("does not filter a list whose values name no crop", () => {
    const plain = { ...catalogs, SEED_VARIETY: readCatalogRows([{ id: "V1", code: "V1", name: "Local" }]) };
    expect(fieldChoices(section, field("seed_variety"), { commodity: "TEFF" }, plain).map((c) => c.value)).toEqual(["V1"]);
  });
});
