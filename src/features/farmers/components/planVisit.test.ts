import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "@/store/useAuthStore";
import type { Farmer } from "../types";
import { applyLocked, EMPTY_PLAN_AREA, farmerDetailsProblem, farmerMobile, farmersWithoutMobile, fromVisitEdit, mobileProblem, newFarmerVisitDetails, visitMobile, isPastTimeToday, joinNames, matchFarmers, MAX_BATCH_FARMERS, mergeBatchRows, parseLocation, PAST_TIME_GRACE_MIN, pickPlanArea, planAreaFilters, planFarmers, toggleFarmer, toVisitEdit, visitGeoCodes } from "./planVisit";
import { visitAreaScope } from "./planVisitArea";
import { addAreaRows, resetAreaNames } from "@/features/masterData";

// The area tree places each code under its parent, as the geo Master Data lists do.
beforeEach(() => {
  resetAreaNames();
  addAreaRows("region", "ET", [{ code: "ET04", name: "Oromia" }]);
  addAreaRows("zone", "ET04", [{ code: "ET0401", name: "West Shewa" }]);
  addAreaRows("woreda", "ET0401", [{ code: "ET040101", name: "Bako Tibe" }]);
});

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

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  globalThis.sessionStorage = new MemoryStorage();
  globalThis.localStorage = new MemoryStorage();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  useAuthStore.getState().signIn({ id: "u", name: "u", email: "u" }, "DA", { accessToken: "t", refreshToken: "r", expiresAt: Date.now() + 600_000 });
});

const farmer = (id: string) => ({ id, name: `Farmer ${id}` }) as Farmer;

describe("toggleFarmer", () => {
  it("adds a farmer and removes them on a second toggle", () => {
    const one = toggleFarmer([], farmer("a"));
    expect(one.map((f) => f.id)).toEqual(["a"]);
    expect(toggleFarmer(one, farmer("a"))).toEqual([]);
  });

  it("keeps a full batch at MAX_BATCH_FARMERS but still allows removing", () => {
    const full = Array.from({ length: MAX_BATCH_FARMERS }, (_, i) => farmer(String(i)));
    expect(toggleFarmer(full, farmer("x"))).toBe(full);
    expect(toggleFarmer(full, farmer("0"))).toHaveLength(MAX_BATCH_FARMERS - 1);
  });
});

describe("joinNames", () => {
  it("joins one, two and more names", () => {
    expect(joinNames([])).toBe("");
    expect(joinNames(["A"])).toBe("A");
    expect(joinNames(["A", "B"])).toBe("A and B");
    expect(joinNames(["A", "B", "C"])).toBe("A, B and C");
  });
});

describe("farmerMobile", () => {
  const withPhone = (id: string, phone?: string) => ({ ...farmer(id), phone }) as Farmer;

  it("is the farmer's phone number, trimmed, or empty without one", () => {
    expect(farmerMobile(withPhone("a", " +251911234567 "))).toBe("+251911234567");
    expect(farmerMobile(withPhone("b", "  "))).toBe("");
    expect(farmerMobile(withPhone("c"))).toBe("");
  });

  it("lists the farmers without a phone number only when the SMS is asked for", () => {
    const farmers = [withPhone("a", "+251911234567"), withPhone("b", ""), withPhone("c")];
    expect(farmersWithoutMobile(farmers, true).map((f) => f.id)).toEqual(["b", "c"]);
    expect(farmersWithoutMobile(farmers, false)).toEqual([]);
  });
});

describe("a mobile number typed for a farmer without one", () => {
  const farmer = (id: string, phone?: string) => ({ id, name: id, phone }) as unknown as Farmer;

  it("is optional, and must be a real number when given", () => {
    expect(mobileProblem("")).toBeNull();
    expect(mobileProblem("   ")).toBeNull();
    expect(mobileProblem("+251911234567")).toBeNull();
    expect(mobileProblem("0911 234 567")).toBeNull();
    expect(mobileProblem("0911-234-567")).toBeNull();
    expect(mobileProblem("12345")).toMatch(/valid mobile number/);
    expect(mobileProblem("abc0911234567")).toMatch(/valid mobile number/);
  });

  it("is used only when the list has no number for the farmer, without its spaces and dashes", () => {
    expect(visitMobile(farmer("a", "+251911000001"), { a: "+251922000002" })).toBe("+251911000001");
    expect(visitMobile(farmer("b"), { b: " 0911 234-567 " })).toBe("0911234567");
    expect(visitMobile(farmer("c"), {})).toBe("");
    expect(visitMobile(farmer("c"))).toBe("");
  });
});

describe("matchFarmers", () => {
  const f = (id: string, name: string, phone: string, kebele: string) => ({ id, name, phone, kebele }) as Farmer;
  const farmers = [f("a", "Abebe Kebede", "+251911234567", "Gedo"), f("b", "Chaltu Dinkesa", "+251922334455", "Lume"), f("c", "No Phone", "", "Gedo")];
  const ids = (term: string) => matchFarmers(term, farmers).map((x) => x.id);

  it("finds a farmer by phone number however it is typed", () => {
    expect(ids("0911234567")).toEqual(["a"]);
    expect(ids("911234567")).toEqual(["a"]);
    expect(ids("+251911234567")).toEqual(["a"]);
    expect(ids("+251 91 123 4567")).toEqual(["a"]);
    expect(ids("0922")).toEqual(["b"]);
  });

  it("still finds by name and kebele, and lists everyone for an empty term", () => {
    expect(ids("chaltu")).toEqual(["b"]);
    expect(ids("gedo")).toEqual(["a", "c"]);
    expect(ids("")).toEqual(["a", "b", "c"]);
  });
});

describe("a failed visit's edit", () => {
  const sent = { farmer_id: "FR-1", farmer_name: "Abebe", date: "2026-11-20", time: "10:00", visit_type: "Advisory", purpose: " Advice ", duration_min: 45, priority: "High" as const, priority_reason: "Overdue", plot_ref: "plot-1", region_code: "ET04", zone_code: "ET0401", woreda_code: "ET040101", kebele_code: "ET04010105", location: { lat: 9.01, lng: 38.75 }, notify_farmer_sms: true, farmer_mobile: "+251911234567", advisory_qa: [{ question: "When to sow?", answer: "June" }], client_op_id: "op-1" };
  const now = new Date("2026-11-01T08:00:00");

  it("opens what was sent and sends it back unchanged", () => {
    const edit = toVisitEdit(sent);
    expect(edit.location).toEqual({ plotRef: "plot-1", lat: "9.01", lng: "38.75" });
    expect(edit.advisoryQa).toEqual([{ id: 1, question: "When to sow?", answer: "June" }]);
    expect(fromVisitEdit(edit, now).request).toEqual({ ...sent, purpose: "Advice" });
  });

  it("writes the edited plot, priority reason and questions back", () => {
    const edit = toVisitEdit(sent);
    const out = fromVisitEdit({ request: { ...edit.request, priority_reason: "  " }, location: { plotRef: "plot-2", lat: "", lng: "" }, advisoryQa: [{ id: 1, question: " New one? ", answer: "" }, { id: 2, question: " ", answer: "dropped" }] }, now).request!;
    expect(out.plot_ref).toBe("plot-2");
    expect(out).not.toHaveProperty("location");
    expect(out).not.toHaveProperty("priority_reason");
    expect(out.advisory_qa).toEqual([{ question: "New one?", answer: "" }]);
  });

  it("drops the questions when the visit is no longer Advisory", () => {
    const edit = toVisitEdit(sent);
    expect(fromVisitEdit({ ...edit, request: { ...edit.request, visit_type: "Crop Survey" } }, now).request).not.toHaveProperty("advisory_qa");
  });

  it("refuses an edit without a plot, with a bad location or with an SMS and no number", () => {
    const edit = toVisitEdit(sent);
    expect(fromVisitEdit({ ...edit, location: { plotRef: "", lat: "", lng: "" } }, now).error).toMatch(/Pick the plot/);
    expect(fromVisitEdit({ ...edit, location: { plotRef: "plot-1", lat: "200", lng: "38" } }, now).error).toMatch(/Latitude/);
    expect(fromVisitEdit({ ...edit, request: { ...sent, farmer_mobile: undefined } }, now).error).toMatch(/no phone number/);
  });
});

describe("planFarmers", () => {
  it("sends farmer_mobile with a single visit and with each visit of a batch", async () => {
    const withMobile = (f: Farmer) => ({ ...item(f), farmer_mobile: `+25191100000${f.id}` });
    fetchMock.mockResolvedValueOnce(reply({ data: { name: "V-1", farmer_id: "1" } }));
    await planFarmers([farmer("1")], { user: "da@example.com" }, withMobile);
    expect(JSON.parse(fetchMock.mock.calls[0][1]!.body as string).farmer_mobile).toBe("+251911000001");

    fetchMock.mockResolvedValueOnce(reply({ data: { created: [], failed: [] } }));
    await planFarmers([farmer("1"), farmer("2")], { user: "da@example.com" }, withMobile);
    const sent = JSON.parse(fetchMock.mock.calls[1][1]!.body as string) as { visits: { farmer_mobile: string }[] };
    expect(sent.visits.map((v) => v.farmer_mobile)).toEqual(["+251911000001", "+251911000002"]);
  });

  const item = (f: Farmer) => ({ farmer_id: f.id, farmer_name: f.name, date: "2026-11-20", time: "10:00", visit_type: "Crop Survey", purpose: "", duration_min: 45, priority: "Medium" as const, plot_ref: `plot-${f.id}`, region_code: "ET04", zone_code: "ET0401", woreda_code: "ET040101", kebele_code: "ET04010105", notify_farmer_sms: true, client_op_id: `op-${f.id}` });
  /** The item as POST /visits receives it: date and time under the backend's names. */
  const wire = (f: Farmer) => {
    const { date, time, ...rest } = item(f);
    return { ...rest, scheduled_date: date, scheduled_time: time };
  };
  const reply = (body: unknown, status = 201) => new Response(JSON.stringify(body), { status });

  it("sends the single-visit body for one farmer", async () => {
    fetchMock.mockResolvedValueOnce(reply({ data: { name: "V-a", farmer_id: "a" } }));
    const out = await planFarmers([farmer("a")], { user: "da@example.com" }, item);
    expect(JSON.parse(fetchMock.mock.calls[0][1]!.body as string)).toEqual({ ...wire(farmer("a")), user: "da@example.com" });
    expect(out.planned.map((p) => p.visit.name)).toEqual(["V-a"]);
  });

  it("sends one batch body for several farmers and splits created / failed", async () => {
    fetchMock.mockResolvedValueOnce(reply({ data: { created: [{ name: "V-a", farmer_id: "a" }, { name: "V-c", farmer_id: "c" }], failed: [{ status: "failed", error: "Farmer not in your scope", code: "validation", request: { farmer_id: "b" } }], summary: {} } }));
    const out = await planFarmers([farmer("a"), farmer("b"), farmer("c")], { user: "da@example.com" }, item);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetchMock.mock.calls[0][1]!.body as string)).toEqual({ user: "da@example.com", visits: ["a", "b", "c"].map((id) => wire(farmer(id))) });
    expect(out.planned.map((p) => p.visit.name)).toEqual(["V-a", "V-c"]);
    expect(out.failed).toEqual([{ farmer: farmer("b"), reason: "Farmer not in your scope" }]);
  });

  it("reads each farmer's reason from a 400 where none was planned", async () => {
    const failed = (id: string, error: string) => ({ status: "failed", error, code: "validation", request: { farmer_id: id } });
    fetchMock.mockResolvedValueOnce(reply({ message: "No visits planned", data: { created: [], failed: [failed("a", "scheduled_at is required."), failed("b", "Farmer already has an active visit")], summary: { created: 0 } } }, 400));
    const out = await planFarmers([farmer("a"), farmer("b")], { user: "da@example.com" }, item);
    expect(out.planned).toEqual([]);
    expect(out.failed.map((f) => [f.farmer.id, f.reason])).toEqual([["a", "scheduled_at is required."], ["b", "Farmer already has an active visit"]]);
  });

  it("fails every farmer with the error when the batch call itself fails", async () => {
    fetchMock.mockResolvedValueOnce(reply({ message: "Not permitted" }, 403));
    const out = await planFarmers([farmer("a"), farmer("b")], { user: "da@example.com" }, item);
    expect(out.failed.map((f) => f.reason)).toEqual(["Not permitted", "Not permitted"]);
  });

  it("sends the chosen DA's da_id when an officer plans", async () => {
    fetchMock.mockResolvedValueOnce(reply({ data: { name: "V-a", farmer_id: "a" } }));
    await planFarmers([farmer("a")], { user: "da1@example.com", daId: "DA-001" }, item);
    expect(JSON.parse(fetchMock.mock.calls[0][1]!.body as string)).toMatchObject({ user: "da1@example.com", da_id: "DA-001", farmer_id: "a" });
    fetchMock.mockResolvedValueOnce(reply({ data: { created: [{ name: "V-a", farmer_id: "a" }, { name: "V-b", farmer_id: "b" }], failed: [] } }));
    await planFarmers([farmer("a"), farmer("b")], { user: "da1@example.com", daId: "DA-001" }, item);
    expect(JSON.parse(fetchMock.mock.calls[1][1]!.body as string)).toMatchObject({ user: "da1@example.com", da_id: "DA-001" });
  });
});

describe("mergeBatchRows", () => {
  it("replaces a retried farmer's row in place and keeps the planned ones", () => {
    const first = mergeBatchRows([], [{ farmer: farmer("a"), visitId: "V-a" }], [{ farmer: farmer("b"), reason: "Already has an active visit" }]);
    expect(first.map((r) => [r.farmer.id, r.visitId ?? r.reason])).toEqual([["a", "V-a"], ["b", "Already has an active visit"]]);
    const retried = mergeBatchRows(first, [{ farmer: farmer("b"), visitId: "V-b" }], []);
    expect(retried.map((r) => [r.farmer.id, r.visitId, r.reason])).toEqual([["a", "V-a", undefined], ["b", "V-b", undefined]]);
  });
});

describe("parseLocation", () => {
  it("sends nothing when both are empty", () => {
    expect(parseLocation({ lat: "", lng: " " })).toEqual({});
  });

  it("reads the typed latitude and longitude as numbers", () => {
    expect(parseLocation({ lat: " 9.1234", lng: "37.5678 " })).toEqual({ location: { lat: 9.1234, lng: 37.5678 } });
  });

  it("asks for both when only one is given", () => {
    expect(parseLocation({ lat: "9.1", lng: "" }).error).toMatch(/both/);
  });

  it("rejects text and out-of-range values", () => {
    expect(parseLocation({ lat: "abc", lng: "37" }).error).toMatch(/Latitude/);
    expect(parseLocation({ lat: "91", lng: "37" }).error).toMatch(/Latitude/);
    expect(parseLocation({ lat: "9", lng: "181" }).error).toMatch(/Longitude/);
  });
});

describe("isPastTimeToday", () => {
  // Local time, so the test does not depend on the machine's zone.
  const at = (h: number, m: number) => new Date(2026, 11, 10, h, m, 0);
  const today = "2026-12-10";

  it("refuses a time more than the grace before now, today only", () => {
    expect(isPastTimeToday(today, "09:00", at(10, 0))).toBe(true);
    expect(isPastTimeToday("2026-12-11", "09:00", at(10, 0))).toBe(false);
    expect(isPastTimeToday(today, "", at(10, 0))).toBe(false);
  });

  it("accepts the time the form opened with, even when filled in a few minutes later", () => {
    expect(isPastTimeToday(today, "10:00", at(10, 0))).toBe(false);
    expect(isPastTimeToday(today, "10:00", at(10, PAST_TIME_GRACE_MIN))).toBe(false);
    expect(isPastTimeToday(today, "10:00", at(10, PAST_TIME_GRACE_MIN + 1))).toBe(true);
  });

  it("compares minutes across midnight-adjacent times", () => {
    expect(isPastTimeToday(today, "00:05", at(0, 10))).toBe(false);
    expect(isPastTimeToday(today, "23:50", at(0, 5))).toBe(false);
  });
});

describe("plan area", () => {
  it("picking a level clears the levels under it", () => {
    const picked = pickPlanArea({ region: "ET04", zone: "ET04-Z01", woreda: "ET04-W01", kebele: "ET04-W01-K03" }, "zone", "ET04-Z02");
    expect(picked).toEqual({ region: "ET04", zone: "ET04-Z02", woreda: "", kebele: "" });
  });

  it("sends only the chosen levels as DA filters", () => {
    expect(planAreaFilters(EMPTY_PLAN_AREA)).toEqual({});
    expect(planAreaFilters({ region: "ET04", zone: "", woreda: "ET04-W01", kebele: "" })).toEqual({ region: ["ET04"], woreda: ["ET04-W01"] });
  });
});

describe("a farmer's own details in a batch", () => {
  // Friday 20 Nov 2026, 10:00 local time.
  const now = new Date(2026, 10, 20, 10, 0);
  const ok = { date: "2026-11-21", time: "09:00", duration_min: 45, purpose: "Check the crop" };

  it("starts from today, the current time and 45 minutes, with no purpose", () => {
    expect(newFarmerVisitDetails()).toMatchObject({ duration_min: 45, purpose: "" });
    expect(newFarmerVisitDetails().date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(newFarmerVisitDetails().time).toMatch(/^\d{2}:\d{2}$/);
  });

  it("needs a purpose, a date and a time", () => {
    expect(farmerDetailsProblem(ok, now)).toBeNull();
    expect(farmerDetailsProblem({ ...ok, purpose: "  " }, now)).toBe("Enter the purpose of the visit.");
    expect(farmerDetailsProblem({ ...ok, date: "" }, now)).toBe("Choose a date.");
    expect(farmerDetailsProblem({ ...ok, time: "" }, now)).toBe("Choose a time.");
  });

  it("refuses a past date, and a time already past today", () => {
    expect(farmerDetailsProblem({ ...ok, date: "2026-11-19" }, now)).toBe("You cannot select past date for visit.");
    expect(farmerDetailsProblem({ ...ok, date: "2026-11-20", time: "08:00" }, now)).toBe("For today, pick the current time or later.");
    expect(farmerDetailsProblem({ ...ok, date: "2026-11-20", time: "10:30" }, now)).toBeNull();
  });
});

describe("visitGeoCodes", () => {
  const area = { region: "ET04", zone: "ET0401", woreda: "ET040101", kebele: "ET04010105" };

  it("sends the four codes of the form's area", () => {
    expect(visitGeoCodes(area)).toEqual({ region_code: "ET04", zone_code: "ET0401", woreda_code: "ET040101", kebele_code: "ET04010105" });
  });

  it("takes a level the form leaves empty from the DA the visit is for", () => {
    const agent = { region: "ET04", zone: "ET0401", woreda: "ET040101", kebele: " ET04010107 " };
    expect(visitGeoCodes({ ...area, kebele: "" }, agent)?.kebele_code).toBe("ET04010107");
    expect(visitGeoCodes(EMPTY_PLAN_AREA, agent)).toEqual({ region_code: "ET04", zone_code: "ET0401", woreda_code: "ET040101", kebele_code: "ET04010107" });
  });

  it("is null while a level is still missing, since the backend takes all four or none", () => {
    expect(visitGeoCodes({ ...area, kebele: "" })).toBeNull();
    expect(visitGeoCodes({ ...area, kebele: "" }, { region: "ET04", kebele: null })).toBeNull();
    expect(visitGeoCodes(EMPTY_PLAN_AREA, null)).toBeNull();
  });
});

describe("visit area scope: a level /me gives is no input", () => {
  const all = {
    region: { id: "ET04", name: "Oromia" },
    zone: { id: "ET04-Z01", name: "Zone 1" },
    woreda: { id: "ET04-W01", name: "Woreda 1" },
    kebele: { id: "ET04-W01-K03", name: "Kebele 3" },
  };

  it("when /me gives every level, no level is an input", () => {
    const scope = visitAreaScope(all);
    expect(scope.levels).toEqual([]);
    expect(Object.keys(scope.locked).sort()).toEqual(["kebele", "region", "woreda", "zone"]);
  });

  const upToWoreda = { region: all.region, zone: all.zone, woreda: all.woreda, kebele: null };

  it("when /me gives Region, Zone and Woreda, only the Kebele is an input", () => {
    const scope = visitAreaScope(upToWoreda);
    expect(scope.levels).toEqual(["kebele"]);
    expect(Object.keys(scope.locked).sort()).toEqual(["region", "woreda", "zone"]);
  });

  it("a gap level is locked from the code of the level below it (Zone missing, Region and Woreda given)", () => {
    // Geo codes as Master Data sends them: a Woreda's code holds its Zone's and Region's codes.
    const scope = visitAreaScope({ region: { id: "ET04", name: "Oromia" }, zone: null, woreda: { id: "ET040101", name: "Bako Tibe" }, kebele: null });
    expect(scope.levels).toEqual(["kebele"]);
    expect(scope.locked.zone).toEqual({ id: "ET0401", name: "ET0401" });
    expect(Object.keys(scope.locked).sort()).toEqual(["region", "woreda", "zone"]);
  });

  it("when /me gives nothing, every level is an input", () => {
    expect(visitAreaScope(null)).toEqual({ levels: ["region", "zone", "woreda", "kebele"], locked: {} });
    expect(visitAreaScope({})).toEqual({ levels: ["region", "zone", "woreda", "kebele"], locked: {} });
  });

  it("applyLocked sets the locked levels, whatever was picked", () => {
    const scope = visitAreaScope(upToWoreda);
    expect(applyLocked({ region: "", zone: "", woreda: "", kebele: "ET04-W01-K05" }, scope.locked)).toEqual({
      region: "ET04",
      zone: "ET04-Z01",
      woreda: "ET04-W01",
      kebele: "ET04-W01-K05",
    });
  });
});
