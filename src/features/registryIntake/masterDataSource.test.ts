import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetMasterData } from "@/features/masterData";
import { useAuthStore } from "@/store/useAuthStore";
import { loadCatalogLists, readCatalogRows, type IntakeCatalogs } from "./catalogs";
import { listKey, readIntakeForm, sectionLists } from "./form";
import { changeField, displayValue, fieldChoices } from "./rules";

// widget-data-source with service "get_master_data", as GET /registry_intake_form?form_name=cropsown sends it (2026-12-14).
class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() { return this.map.size; }
  clear() { this.map.clear(); }
  getItem(k: string) { return this.map.get(k) ?? null; }
  key(i: number) { return [...this.map.keys()][i] ?? null; }
  removeItem(k: string) { this.map.delete(k); }
  setItem(k: string, v: string) { this.map.set(k, String(v)); }
}

const geo = (field_name: string, parent: string) => ({ endpoint: "geo-level-values", labelKey: "name", method: "POST", params: { data_type: "geo", field_name, parent }, service: "get_master_data", type: "api", valueKey: "id" });
const select = (name: string, source: unknown) => ({ "column-key": name, widget: "select", "widget-data-path": name, "widget-label": name, "widget-data-source": source });

const form = readIntakeForm({
  form_id: "crop-1",
  register_id: "reg-crop",
  intake_form: {
    tabs: [
      {
        sections: [
          {
            section_id: "plot",
            section_register_id: "reg-crop",
            section_ui_schema: {
              panels: [
                {
                  widgets: [
                    select("production_season", {
                      endpoint: "values",
                      labelKey: "value_display",
                      method: "POST",
                      params: { field_name: "CROP_SEASON", data_type: "attribute", page_size: 200 },
                      service: "get_master_data",
                      type: "api",
                      valueKey: "value_id",
                    }),
                    select("region", geo("region", "ET")),
                    select("zone", geo("zone", "region")),
                    select("woreda", geo("woreda", "zone")),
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
const plot = form.sections[0];
const field = (name: string) => plot.fields.find((f) => f.name === name)!;

const CATALOGS: IntakeCatalogs = {
  "geo:region": readCatalogRows([{ code: "ET04", name: "Oromia" }, { code: "ET07", name: "Sidama" }]),
  "geo:zone@ET04": readCatalogRows([{ code: "ET0401", name: "West Shewa" }]),
  "geo:zone@ET07": readCatalogRows([{ code: "ET0701", name: "Sidama Zone" }]),
};

describe("a get_master_data widget-data-source", () => {
  it("is read with its own params; a parent other than ET names the field the list hangs under", () => {
    expect(field("production_season").catalog).toEqual({ attribute: "CROP_SEASON", valueKey: "value_id", params: { field_name: "CROP_SEASON", data_type: "attribute", page_size: 200 } });
    expect(field("region").catalog).toEqual({ attribute: "geo:region", valueKey: "id", params: { data_type: "geo", field_name: "region", parent: "ET" } });
    expect(field("zone").catalog).toMatchObject({ attribute: "geo:zone", parentField: "region" });
    expect(field("woreda").catalog).toMatchObject({ attribute: "geo:woreda", parentField: "zone" });
  });

  it("asks for a list under a field only once that field holds a value", () => {
    expect(listKey(field("zone"), {})).toBeUndefined();
    expect(sectionLists(form, plot).map((l) => l.key)).toEqual(["CROP_SEASON", "geo:region"]);
    expect(sectionLists(form, plot, [{ region: "ET04" }, { region: "ET07", zone: "ET0701" }])).toEqual([
      { key: "CROP_SEASON", params: { field_name: "CROP_SEASON", data_type: "attribute", page_size: 200 } },
      { key: "geo:region", params: { data_type: "geo", field_name: "region", parent: "ET" } },
      { key: "geo:zone@ET04", params: { data_type: "geo", field_name: "zone", parent: "ET04" } },
      { key: "geo:zone@ET07", params: { data_type: "geo", field_name: "zone", parent: "ET07" } },
      { key: "geo:woreda@ET0701", params: { data_type: "geo", field_name: "woreda", parent: "ET0701" } },
    ]);
  });

  it("offers and names the values under the parent the row holds", () => {
    expect(fieldChoices(plot, field("zone"), {}, CATALOGS)).toEqual([]);
    expect(fieldChoices(plot, field("zone"), { region: "ET04" }, CATALOGS)).toEqual([{ value: "ET0401", label: "West Shewa" }]);
    expect(displayValue(field("zone"), "ET0701", CATALOGS, { region: "ET07" })).toBe("Sidama Zone");
  });

  it("empties the fields under a parent that changes, all the way down", () => {
    const row = { region: "ET04", zone: "ET0401", woreda: "ET040101" };
    expect(changeField(plot, row, "region", "ET07", CATALOGS)).toEqual({ region: "ET07", zone: "", woreda: "" });
    expect(changeField(plot, row, "zone", "ET0402", CATALOGS)).toEqual({ zone: "ET0402", woreda: "" });
    expect(changeField(plot, row, "region", "ET04", CATALOGS)).toEqual({ region: "ET04" });
  });

  describe("reading the lists", () => {
    const fetchMock = vi.fn<typeof fetch>();
    beforeEach(() => {
      globalThis.sessionStorage = new MemoryStorage();
      globalThis.localStorage = new MemoryStorage();
      fetchMock.mockReset();
      vi.stubGlobal("fetch", fetchMock);
      resetMasterData();
      useAuthStore.getState().signIn({ id: "u", name: "u", email: "u" }, "DA", { accessToken: "t", refreshToken: "r", expiresAt: Date.now() + 600_000 });
    });

    it("calls get_master_data with each list's params, the parent field's value as parent", async () => {
      fetchMock.mockImplementation(async () => new Response(JSON.stringify({ status: "success", data: [{ code: "X", name: "X" }] }), { status: 200 }));
      const catalogs = await loadCatalogLists(sectionLists(form, plot, [{ region: "ET04" }]));
      expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
        "/v1/da-services/get_master_data?field_name=CROP_SEASON&data_type=attribute&page_size=200",
        "/v1/da-services/get_master_data?data_type=geo&field_name=region&parent=ET",
        "/v1/da-services/get_master_data?data_type=geo&field_name=zone&parent=ET04",
      ]);
      expect(Object.keys(catalogs)).toEqual(["CROP_SEASON", "geo:region", "geo:zone@ET04"]);
    });
  });
});
