import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ searchRegistryIntake: vi.fn(), fetchSectionRecords: vi.fn() }));
vi.mock("./api", () => api);

import { readIntakeForm } from "./form";
import { landPatch } from "./lands";
import {
  clusterPlanPatch,
  clusterPlansOf,
  earlierRecords,
  heldPlan,
  loadPlans,
  overlookedPlan,
  planKey,
  planLockedColumns,
  planPatch,
  planQuery,
  refusesPlan,
  stageRegisters,
  wantsPlan,
  type PlanQuery,
  type StageRow,
} from "./plans";
import { changeField, isFieldRequired, isFieldVisible, validateIntake, type IntakeValues } from "./rules";
import { heldSowingLand, sowingLands, sowingPatch, staleSowingLand } from "./sowing";

const OWN = "6b06a95a-9a6c-5a33-a33d-c1625716c59c";
const PLANNING = "0c0343ca-bac1-5c41-ae5d-72476fa21033";
const PLANNING_CLUSTER = "62098187-a3f7-517a-be6d-b25da981153e";
const CULTIVATION = "c9ee1d48-93b5-52d5-a8fc-280266a39c10";
const CULTIVATION_CLUSTER = "3392fa94-39fa-5eb7-891d-e593ab973e21";
const SOWING = "ee41a5f0-a5b6-5a9c-a853-f5c728e4d4b2";
const STAGES = {
  planning: { rows: PLANNING, cluster: PLANNING_CLUSTER },
  cultivation: { rows: CULTIVATION, cluster: CULTIVATION_CLUSTER },
  sowing: { rows: SOWING },
};

type Column = Record<string, unknown>;
const select = (key: string, extra: Column = {}): Column => ({ "column-key": key, widget: "select", "widget-data-path": key, "widget-label": key, ...extra });
const text = (key: string, extra: Column = {}): Column => ({ "column-key": key, widget: "text", "widget-data-path": key, "widget-label": key, ...extra });
const yesNo = { "widget-data-source": { type: "static", options: [{ label: "Yes", value: true }, { label: "No", value: false }] } };
const when = (status: string) => ({ "widget-data-options": { action: "show", condition: { field: "cluster_status", value: status, operator: "contains" } } });

/** A crop form of the registry (render_intake_form, 2026-12-28), shortened: the lookup, the season, and its tables. */
function cropForm(tables: { id: string; register: string; columns: Column[]; table?: Column }[]) {
  return readIntakeForm({
    form_id: "form",
    register_id: OWN,
    intake_form: {
      tabs: [
        {
          sections: [
            {
              section_id: "lookup",
              section_register_id: OWN,
              section_order: 1,
              section_ui_schema: { panels: [{ widgets: [{ widget: "text", "widget-data-path": `${OWN}.farmer_id`, "widget-label": "Farmer ID" }, { widget: "text", "widget-data-path": `${OWN}.fayda_fan_id`, "widget-label": "FAN" }] }] },
            },
            {
              section_id: "season",
              section_register_id: OWN,
              section_order: 2,
              section_ui_schema: { panels: [{ widgets: [{ widget: "select", "widget-data-path": `${OWN}.crop_year`, "widget-label": "Crop year" }, { widget: "select", "widget-data-path": `${OWN}.production_season`, "widget-label": "Production season" }] }] },
            },
            ...tables.map((t, i) => ({
              section_id: t.id,
              section_register_id: t.register,
              is_list: true,
              section_order: 3 + i,
              section_ui_schema: { panels: [{ widgets: [{ widget: "dialog-table", "widget-data-path": `${t.register}.records`, "widget-data-columns": t.columns, ...t.table }] }] },
            })),
          ],
        },
      ],
    },
  });
}
type Section = ReturnType<typeof readIntakeForm>["sections"][number];
const fieldOf = (section: Section, name: string) => section.fields.find((f) => f.name === name)!;
const values = { lookup: [{ farmer_id: "FR-6095127685", fayda_fan_id: "0000202611240001" }], season: [{ crop_year: "2026", production_season: "SEASON_BELG" }] };

// ── Cultivation: "Is there an approved plan?" ───────────────────────────────────────────────────────────────────────

const cultivationForm = cropForm([
  {
    id: "cultivation",
    register: CULTIVATION,
    columns: [
      select("is_planning_record_created", { "oan-earlier-stages": ["planning"], ...yesNo }),
      text("land_id", {
        "oan-land-picker": true,
        "widget-required": true,
        "oan-plan-pick": { fan: "fayda_fan_id", fill: ["land_id", "commodity", "land_area", "kebele", "season", "start_gc", "seed_variety"], when: "is_planning_record_created", year: "crop_year", farmer: "farmer_id", season: "production_season" },
      }),
      { ...text("land_area", { "oan-fill": "land", "widget-readonly": true }), widget: "number" },
      text("kebele", { "oan-fill": "land", "widget-readonly": true }),
      select("season", { "oan-fill": "season" }),
      { ...text("start_gc", { "oan-fill": "earlier" }), widget: "date" },
      select("crop_category", { "oan-fill": "earlier", "oan-required": true }),
      select("commodity", { "widget-data-options": { action: "require", condition: { field: "is_planning_record_created", value: false, operator: "equals" } } }),
      select("seed_variety", { "oan-fill": "earlier" }),
    ],
  },
]);
const cultivation = cultivationForm.sections[2];
const picker = fieldOf(cultivation, "land_id");

// What staging answered for Blen Tesfaye Gebremariam: a Belg 2026 record with one plan, a Meher one without.
const SEARCH = [
  { internal_record_id: "rec-belg", record_name: "FR-6095127685", display_fields: [{ field_name: "farmer_id", value: "FR-6095127685" }] },
  { internal_record_id: "rec-meher", record_name: "FR-6095127685", display_fields: [{ field_name: "farmer_id", value: "FR-6095127685" }] },
  { internal_record_id: "rec-other", display_fields: [{ field_name: "farmer_id", value: "FR-0000000001" }] },
];
const PLAN = { internal_record_id: "plan-1", record_status: "ACTIVE", land_id: "6f1c7e69-416b-4672-9e96-3f293658e761", season: "SEASON_BELG", commodity: "field_pea", land_area: null, kebele: "Adi Hageray", start_gc: "2026-02-01", seed_variety: "VAR_FIELD_PEA_HASSET" };
const ROWS: Record<string, Record<string, unknown>[]> = {
  [`rec-belg|${OWN}`]: [{ farmer_id: "FR-6095127685", crop_year: "2026", production_season: "SEASON_BELG", record_status: "ACTIVE" }],
  [`rec-meher|${OWN}`]: [{ farmer_id: "FR-6095127685", crop_year: "2026", production_season: "SEASON_MEHER", record_status: "ACTIVE" }],
  [`rec-belg|${PLANNING}`]: [PLAN, { ...PLAN, internal_record_id: "plan-gone", record_status: "INACTIVE" }, { ...PLAN, internal_record_id: "plan-noland", land_id: "" }],
  [`rec-meher|${PLANNING}`]: [{ ...PLAN, internal_record_id: "plan-meher", season: "SEASON_MEHER" }],
};

beforeEach(() => {
  api.searchRegistryIntake.mockReset().mockResolvedValue(SEARCH);
  api.fetchSectionRecords.mockReset().mockImplementation(async (_form: string, record: string, register: string) => ROWS[`${record}|${register}`] ?? []);
});

describe("readIntakeForm: a land picker's earlier records", () => {
  it("reads the question, the plan pick's fill and the required crop category", () => {
    expect(picker.earlier).toEqual({
      prefix: "",
      question: "is_planning_record_created",
      stages: ["planning"],
      crop: "commodity",
      fill: ["land_id", "commodity", "land_area", "kebele", "season", "start_gc", "seed_variety"],
      land: ["land_area", "kebele"],
      earlierColumns: ["start_gc", "crop_category", "seed_variety"],
      clusterPlan: false,
      clustered: false,
      farmer: "farmer_id",
      fan: "fayda_fan_id",
      year: "crop_year",
      season: "production_season",
    });
    expect(fieldOf(cultivation, "crop_category").required).toBe(true);
  });

  it("reads a rule written in widget-data-options itself, not under actions", () => {
    expect(isFieldRequired(fieldOf(cultivation, "commodity"), { is_planning_record_created: "false" })).toBe(true);
    expect(isFieldRequired(fieldOf(cultivation, "commodity"), { is_planning_record_created: "true" })).toBe(false);
  });
});

describe("wantsPlan / refusesPlan / planQuery", () => {
  it("starts from a plan only while the question holds Yes", () => {
    expect(wantsPlan(cultivation, picker, { is_planning_record_created: "true" })).toBe(true);
    expect(wantsPlan(cultivation, picker, { is_planning_record_created: "false" })).toBe(false);
    expect(refusesPlan(cultivation, picker, { is_planning_record_created: "false" })).toBe(true);
    expect(wantsPlan(cultivation, picker, {})).toBe(false);
    expect(refusesPlan(cultivation, picker, {})).toBe(false);
  });

  it("asks for the farmer's plans of the form's crop year and season", () => {
    expect(planQuery(cultivationForm, values, cultivation, picker, STAGES)).toEqual({ farmer: { field: "farmer_id", value: "FR-6095127685" }, year: "2026", season: "SEASON_BELG", registers: [{ stage: "planning", register: PLANNING }] });
    const byFan = planQuery(cultivationForm, { ...values, lookup: [{ fayda_fan_id: "0000202611240001" }] }, cultivation, picker, STAGES);
    expect(byFan?.farmer).toEqual({ field: "fayda_fan_id", value: "0000202611240001" });
  });

  it("asks nothing without the season, or without the stage's register", () => {
    expect(planQuery(cultivationForm, { ...values, season: [{ crop_year: "2026" }] }, cultivation, picker, STAGES)).toBeUndefined();
    expect(planQuery(cultivationForm, values, cultivation, picker, {})).toBeUndefined();
  });
});

describe("loadPlans / earlierRecords", () => {
  const query = planQuery(cultivationForm, values, cultivation, picker, STAGES) as PlanQuery;

  it("reads the active rows of the farmer's record of that year and season, and offers those with a land", async () => {
    const rows = await loadPlans("cropsown", OWN, query);
    expect(rows.map((r) => r.row.internal_record_id)).toEqual(["plan-1", "plan-noland"]);
    expect(api.searchRegistryIntake).toHaveBeenCalledWith("cropsown", "FR-6095127685");
    // Another farmer's record is not opened.
    expect(api.fetchSectionRecords).not.toHaveBeenCalledWith("cropsown", "rec-other", expect.anything());
    expect(earlierRecords(rows, picker.earlier!)).toEqual([{ key: "planning:plan-1", stage: "planning", land: PLAN.land_id, crop: "FIELD_PEA", row: PLAN }]);
  });

  it("finds nothing for a season the farmer has no plan in", async () => {
    expect(await loadPlans("cropsown", OWN, { ...query, season: "SEASON_BEGA" })).toEqual([]);
  });

  it("keys a read by farmer, year, season and register", () => {
    expect(planKey(query)).toBe(`farmer_id|FR-6095127685|2026|SEASON_BELG|planning:${PLANNING}`);
  });
});

describe("picking an earlier record", () => {
  const [rec] = earlierRecords([{ stage: "planning", row: PLAN }], picker.earlier!);

  it("copies the record's filled columns into the row, emptying what it does not hold", () => {
    expect(planPatch(picker, rec)).toEqual({ land_id: PLAN.land_id, commodity: "field_pea", land_area: "", kebele: "Adi Hageray", season: "SEASON_BELG", start_gc: "2026-02-01", seed_variety: "VAR_FIELD_PEA_HASSET" });
    expect(heldPlan([rec], picker, planPatch(picker, rec))).toBe(rec);
    expect(heldPlan([rec], picker, {})).toBeUndefined();
  });

  it("empties what the record filled when the answer changes, keeping the form's season", () => {
    const row = { is_planning_record_created: "true", ...planPatch(picker, rec), crop_category: "CROPCAT_FOOD_LEGUME" };
    expect(changeField(cultivation, row, "is_planning_record_created", "false", {})).toEqual({
      is_planning_record_created: "false",
      land_id: "",
      commodity: "",
      kebele: "",
      start_gc: "",
      seed_variety: "",
    });
  });

  it("tells a row that answered No that its land and crop have a record", () => {
    expect(overlookedPlan([rec], picker, { is_planning_record_created: "false", land_id: PLAN.land_id.toUpperCase(), commodity: "FIELD_PEA" })).toBe(rec);
    expect(overlookedPlan([rec], picker, { is_planning_record_created: "false", land_id: PLAN.land_id, commodity: "teff" })).toBeUndefined();
    expect(overlookedPlan([rec], picker, { is_planning_record_created: "false", land_id: PLAN.land_id })).toBeUndefined();
  });
});

// ── Sowing: an independent land and a cluster's, each "recorded earlier?" ───────────────────────────────────────────

const sowingForm = cropForm([
  {
    id: "sowing",
    register: SOWING,
    columns: [
      { ...select("cluster_status"), widget: "multi-select" },
      select("is_cluster_land_recorded", { "oan-earlier-stages": ["cultivation", "planning"], ...yesNo, ...when("CLUSTERED") }),
      text("cluster_land_id", { "oan-land-picker": true, "widget-data-options": { actions: [{ action: "show", condition: { field: "cluster_status", value: "CLUSTERED", operator: "contains" } }] } }),
      select("cluster_region", { "oan-fill": "land", "widget-readonly": true, "oan-hide-when-empty": true, ...when("CLUSTERED") }),
      text("cluster_name", { "oan-fill": "earlier", ...when("CLUSTERED") }),
      select("cluster_season", { "oan-fill": "season", ...when("CLUSTERED") }),
      { ...text("cluster_area_sown", when("CLUSTERED")), widget: "number" },
      select("is_land_recorded", { "oan-earlier-stages": ["cultivation", "planning"], ...yesNo, ...when("INDEPENDENT") }),
      text("land_id", { "oan-land-picker": true, ...when("INDEPENDENT") }),
      select("region", { "oan-fill": "land", "widget-readonly": true, ...when("INDEPENDENT") }),
      select("plot_category", { "oan-fill": "earlier", ...when("INDEPENDENT") }),
      select("commodity", when("INDEPENDENT")),
      { ...text("sowing_date", when("INDEPENDENT")), widget: "date" },
      select("has_pest_disease", { ...yesNo, ...when("INDEPENDENT") }),
      select("cluster_has_pest_disease", { ...yesNo, ...when("CLUSTERED") }),
    ],
  },
  {
    id: "incidents",
    register: "17cab427-590c-5db2-b6dc-5e224de97f65",
    table: { "oan-sowing-register": SOWING },
    columns: [
      text("land_id", { "oan-sowing": "land", "widget-required": true }),
      select("cluster_status", { "oan-sowing": "cluster_status" }),
      text("cluster_name", { "oan-sowing": "cluster_name" }),
      select("commodity", { "oan-sowing": "commodity" }),
      select("infestation_type", { "oan-row-validation": { required: true } }),
    ],
  },
]);
const sowing = sowingForm.sections[2];
const own = fieldOf(sowing, "land_id");
const cluster = fieldOf(sowing, "cluster_land_id");

describe("Sowing: the two land pickers of a row", () => {
  it("splits the row into the independent part and the cluster part", () => {
    expect(own.earlier).toMatchObject({ prefix: "", question: "is_land_recorded", stages: ["cultivation", "planning"], crop: "commodity", land: ["region"], earlierColumns: ["plot_category"], clustered: false });
    expect(cluster.earlier).toMatchObject({ prefix: "cluster_", question: "is_cluster_land_recorded", land: ["cluster_region"], earlierColumns: ["cluster_name"], clustered: true, fill: ["cluster_land_id", "cluster_region", "cluster_name"] });
    expect(cluster.earlier?.crop).toBeUndefined();
    expect(["region", "plot_category", "commodity", "cluster_status"].map((n) => fieldOf(sowing, n).part)).toEqual(["land_id", "land_id", "land_id", "land_id"]);
    expect(["cluster_region", "cluster_name", "cluster_season"].map((n) => fieldOf(sowing, n).part)).toEqual(["cluster_land_id", "cluster_land_id", "cluster_land_id"]);
  });

  it("reads a cluster's records from the stages' cluster registers", () => {
    expect(stageRegisters(cluster.earlier!, STAGES)).toEqual([
      { stage: "cultivation", register: CULTIVATION_CLUSTER },
      { stage: "planning", register: PLANNING_CLUSTER },
    ]);
    expect(stageRegisters(own.earlier!, STAGES)).toEqual([
      { stage: "cultivation", register: CULTIVATION },
      { stage: "planning", register: PLANNING },
    ]);
  });

  it("a land picked fills only its own part of the row", () => {
    const land = { id: "L9", label: "Land ID L9", values: { region: "ET04", land_area: "2" } };
    expect(landPatch(sowing, cluster, land)).toEqual({ cluster_land_id: "L9", cluster_region: "ET04" });
    expect(landPatch(sowing, own, land)).toEqual({ land_id: "L9", region: "ET04" });
  });

  it("shows a filled column only once it holds something (oan-hide-when-empty)", () => {
    const status = { cluster_status: '["CLUSTERED"]' };
    expect(isFieldVisible(fieldOf(sowing, "cluster_region"), status)).toBe(false);
    expect(isFieldVisible(fieldOf(sowing, "cluster_region"), { ...status, cluster_region: "ET04" })).toBe(true);
    expect(isFieldVisible(fieldOf(sowing, "cluster_name"), status)).toBe(true);
    expect(isFieldVisible(fieldOf(sowing, "commodity"), status)).toBe(false);
  });

  it("offers a cultivation over the plan of the same land and crop, last approved first", () => {
    const rows: StageRow[] = [
      { stage: "cultivation", row: { internal_record_id: "c1", land_id: "L1", commodity: "crop_teff", plot_category: "PC_A", last_approved_at: "2026-03-01" } },
      { stage: "cultivation", row: { internal_record_id: "c2", land_id: "L5", commodity: "crop_teff", cluster_status: "CLUSTERED" } },
      { stage: "planning", row: { internal_record_id: "p1", land_id: "L1", commodity: "Teff", plot_category: "PC_B", last_approved_at: "2026-01-01" } },
      { stage: "planning", row: { internal_record_id: "p2", land_id: "L2", commodity: "crop_maize", last_approved_at: "2026-04-01" } },
    ];
    expect(earlierRecords(rows, own.earlier!).map((r) => r.key)).toEqual(["planning:p2", "cultivation:c1"]);
  });

  it("reads a cluster's columns without their prefix, and writes them into the cluster part", () => {
    const rows: StageRow[] = [
      // A cultivation cluster row, and a sowing row's cluster part (cluster_land_id).
      { stage: "cultivation", row: { internal_record_id: "cc1", land_id: "L9", cluster_name: "Adi", region: "ET04" } },
      { stage: "planning", row: { internal_record_id: "s1", cluster_status: "INDEPENDENT", land_id: "L1" } },
      { stage: "planning", row: { internal_record_id: "s2", cluster_status: '["CLUSTERED"]', cluster_land_id: "L7", cluster_name: "Mai", cluster_region: "ET01" } },
    ];
    const records = earlierRecords(rows, cluster.earlier!);
    expect(records.map((r) => r.land)).toEqual(["L9", "L7"]);
    expect(planPatch(cluster, records[0])).toEqual({ cluster_land_id: "L9", cluster_region: "ET04", cluster_name: "Adi" });
    expect(planPatch(cluster, records[1])).toEqual({ cluster_land_id: "L7", cluster_region: "ET01", cluster_name: "Mai" });
  });

  it("empties only the cluster part when its answer changes", () => {
    const row = { cluster_status: '["INDEPENDENT","CLUSTERED"]', is_cluster_land_recorded: "true", cluster_land_id: "L9", cluster_region: "ET04", cluster_name: "Adi", land_id: "L1", region: "ET05" };
    expect(changeField(sowing, row, "is_cluster_land_recorded", "false", {})).toEqual({ is_cluster_land_recorded: "false", cluster_land_id: "", cluster_region: "", cluster_name: "" });
  });
});

// ── Cultivation cluster table: the approved cluster plan of the land picked ─────────────────────────────────────────

const clusterForm = cropForm([
  {
    id: "clusters",
    register: CULTIVATION_CLUSTER,
    columns: [
      text("land_id", { "oan-land-picker": true, "widget-required": true, "oan-cluster-plan": true }),
      text("cluster_id", { "oan-fill": "earlier", "widget-readonly": true }),
      text("cluster_name", { "oan-fill": "earlier" }),
      { ...text("start_gc", { "oan-fill": "earlier" }), widget: "date" },
      select("region", { "oan-fill": "land", "widget-readonly": true }),
      text("sub_kebele", { "oan-fill": "earlier" }),
      { ...text("establishing_date"), widget: "date" },
    ],
  },
]);
const clusters = clusterForm.sections[2];
const clusterPicker = fieldOf(clusters, "land_id");

describe("oan-cluster-plan", () => {
  const rows: StageRow[] = [
    { stage: "planning", row: { internal_record_id: "cp1", land_id: "BLEN-LAND-1", cluster_id: "CL-1", cluster_name: "Adi", start_gc: "2026-02-01", sub_kebele: "Got 1" } },
    { stage: "planning", row: { internal_record_id: "cp2", land_id: "BLEN-LAND-1", cluster_id: "CL-2", cluster_name: "Mai", start_gc: "2026-02-10" } },
    { stage: "planning", row: { internal_record_id: "cp3", land_id: "OTHER", cluster_id: "CL-3" } },
  ];
  const records = earlierRecords(rows, clusterPicker.earlier!);

  it("reads the planning stage's cluster register, with no question", () => {
    expect(clusterPicker.earlier).toMatchObject({ clusterPlan: true, clustered: true, stages: ["planning"], earlierColumns: ["cluster_id", "cluster_name", "start_gc", "sub_kebele"], land: ["region"] });
    expect(clusterPicker.earlier?.question).toBeUndefined();
    expect(planQuery(clusterForm, values, clusters, clusterPicker, STAGES)?.registers).toEqual([{ stage: "planning", register: PLANNING_CLUSTER }]);
  });

  it("finds a land's plans by its record id or its Land ID", () => {
    expect(clusterPlansOf(records, ["0065cd98", "BLEN-LAND-1"]).map((r) => r.key)).toEqual(["planning:cp1", "planning:cp2"]);
    expect(clusterPlansOf(records, ["0065cd98"])).toEqual([]);
  });

  it("fills what the row does not hold, and always the cluster's id and dates", () => {
    const row = { land_id: "0065cd98", cluster_name: "typed", start_gc: "2026-01-01" };
    expect(clusterPlanPatch(clusterPicker, records[0], row)).toEqual({ cluster_id: "CL-1", start_gc: "2026-02-01", sub_kebele: "Got 1" });
  });

  it("replaces what the plan picked before wrote, and leaves what it never held", () => {
    const row = { land_id: "0065cd98", cluster_id: "CL-1", cluster_name: "Adi", start_gc: "2026-02-01", sub_kebele: "Got 1" };
    expect(clusterPlanPatch(clusterPicker, records[1], row, records[0])).toEqual({ cluster_id: "CL-2", cluster_name: "Mai", start_gc: "2026-02-10" });
  });
});

// ── Infestation incidents: the lands of the Sowing rows ─────────────────────────────────────────────────────────────

describe("oan-sowing-register", () => {
  const incidents = sowingForm.sections[3];
  const sown: IntakeValues = {
    ...values,
    sowing: [
      { cluster_status: '["INDEPENDENT","CLUSTERED"]', land_id: "L1", commodity: "crop_teff", has_pest_disease: "true", cluster_land_id: "L9", cluster_name: "Adi", cluster_has_pest_disease: "false" },
      { cluster_status: "", land_id: "L2", commodity: "crop_maize", has_pest_disease: "false" },
    ],
  };

  it("offers each land of the Sowing rows once, with its status, cluster and crop", () => {
    expect(incidents.sowingRegister).toBe(SOWING);
    expect(sowingLands(sowingForm, sown, incidents).map((l) => [l.land, l.status, l.clusterName, l.commodity, l.pest])).toEqual([
      ["L1", "INDEPENDENT", "", "crop_teff", true],
      ["L9", "CLUSTERED", "Adi", "", false],
      ["L2", "INDEPENDENT", "", "crop_maize", false],
    ]);
  });

  it("writes the land picked into the row, and knows it again", () => {
    const lands = sowingLands(sowingForm, sown, incidents);
    const patch = sowingPatch(incidents, lands[1]);
    expect(patch).toEqual({ land_id: "L9", cluster_status: "CLUSTERED", cluster_name: "Adi", commodity: "" });
    expect(heldSowingLand(lands, incidents, patch)).toEqual(lands[1]);
  });

  it("asks for an incident of a land with Pest / Disease Yes, and refuses one the Sowing rows no longer have", () => {
    const lands = sowingLands(sowingForm, sown, incidents);
    expect(validateIntake(sowingForm, { ...sown, incidents: [] }, "incidents")).toEqual({
      incidents: "Pest / Disease Occurrence is Yes in the Sowing details; add at least one infestation incident for Land ID: L1",
    });
    const l1 = { ...sowingPatch(incidents, lands[0]), infestation_type: "INFT_PEST" };
    expect(validateIntake(sowingForm, { ...sown, incidents: [l1] }, "incidents")).toEqual({});
    const moved = { ...l1, land_id: "L3" };
    expect(staleSowingLand(lands, incidents, moved)).toBe(true);
    expect(validateIntake(sowingForm, { ...sown, incidents: [moved] }, "incidents")).toEqual({
      "incidents.0.land_id": "The Sowing details no longer have this land with this crop and cluster; choose the land again.",
      incidents: "Pest / Disease Occurrence is Yes in the Sowing details; add at least one infestation incident for Land ID: L1",
    });
  });

  it("reads oan-row-validation's required", () => {
    expect(fieldOf(incidents, "infestation_type").required).toBe(true);
  });
});

// ── Cultivation from an approved plan: "Is plot registered?" and the plan's columns read-only (2026-12-28) ─────────────

const registeredForm = cropForm([
  {
    id: "cultivation",
    register: CULTIVATION,
    columns: [
      select("is_planning_record_created", { "oan-earlier-stages": ["planning"], ...yesNo }),
      text("land_id", {
        "oan-land-picker": true,
        "oan-plan-pick": { fill: ["land_id", "commodity", "kebele", "season", "start_gc", "seed_variety"], when: "is_planning_record_created" },
      }),
      {
        ...select("is_plot_not_registered", { "oan-fill": "registered", "widget-readonly": true }),
        widget: "radio",
        "widget-data-source": { type: "static", options: [{ label: "Yes", value: false }, { label: "No", value: true }] },
      },
      text("kebele", { "oan-fill": "land", "widget-readonly": true }),
      select("season", { "oan-fill": "season", "oan-season-dates": { start: "start_gc", end: "end_gc", year: `${OWN}.crop_year` } }),
      { ...text("start_gc", { "oan-fill": "earlier" }), widget: "date" },
      { ...text("end_gc", { "oan-fill": "earlier" }), widget: "date" },
      select("crop_category", { "oan-fill": "earlier" }),
      select("commodity", { "oan-crop-filter": { category: "crop_category", fill: { scientific_name: "scientific_name" } } }),
      select("seed_variety", { "oan-fill": "earlier" }),
      text("scientific_name"),
      text("local_name"),
    ],
  },
]);
const planned = registeredForm.sections[2];
const plannedPicker = fieldOf(planned, "land_id");
const [plannedRec] = earlierRecords([{ stage: "planning", row: PLAN }], plannedPicker.earlier!);

describe("a plan picked: is the plot registered", () => {
  it("is filled even when oan-plan-pick does not list it: Yes for a plan's plot", () => {
    expect(plannedPicker.earlier?.fill).toContain("is_plot_not_registered");
    expect(planPatch(plannedPicker, plannedRec)).toMatchObject({ land_id: PLAN.land_id, is_plot_not_registered: "false" });
  });

  it("takes what the plan says when it says it", () => {
    const [own] = earlierRecords([{ stage: "planning", row: { ...PLAN, is_plot_not_registered: true } }], plannedPicker.earlier!);
    expect(planPatch(plannedPicker, own).is_plot_not_registered).toBe("true");
  });

  it("is emptied with the rest when the plan is taken off", () => {
    expect(planPatch(plannedPicker, null).is_plot_not_registered).toBe("");
  });
});

describe("a plan picked: its columns are read-only", () => {
  const row = {
    is_planning_record_created: "true",
    ...planPatch(plannedPicker, plannedRec),
    end_gc: "2026-05-31",
    crop_category: "CROPCAT_FOOD_LEGUME",
    scientific_name: "Pisum sativum",
  };

  it("locks what the plan and the crop filled, the crop category, the season's dates and the registered flag", () => {
    expect([...planLockedColumns(planned, row)].sort()).toEqual(["crop_category", "end_gc", "is_plot_not_registered", "kebele", "scientific_name", "season", "seed_variety", "start_gc"]);
  });

  it("leaves the land, the crop, empty columns and the user's own columns open", () => {
    const locked = planLockedColumns(planned, row);
    for (const open of ["land_id", "commodity", "local_name"]) expect(locked.has(open)).toBe(false);
  });

  it("leaves the crop category open while the plan has no crop", () => {
    expect(planLockedColumns(planned, { ...row, commodity: "" }).has("crop_category")).toBe(false);
  });

  it("locks nothing while the answer is No, or before a plan is picked", () => {
    expect(planLockedColumns(planned, { ...row, is_planning_record_created: "false" }).size).toBe(0);
    expect(planLockedColumns(planned, { ...row, land_id: "" }).size).toBe(0);
  });
});
