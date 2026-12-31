import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "@/store/useAuthStore";
import { canActOnVisit, canAddEvidence, canCancel, canLogOutcome, canReschedule, canStartVisit, cancelVisit, evidenceProblem, fetchActivityReport, fetchVisit, followUpSkippedText, formatVisitTime, listFarmerAdvisory, listLatestVisits, listVisits, rescheduleVisit, startVisit, submitVisitOutcome, toVisitRecord, uploadVisitEvidence, type ApiVisit } from "./api";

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

const apiVisit: ApiVisit = {
  name: "DA-VIS-2026-0000123",
  da_id: "DA-000003",
  farmer_id: "FRM-000103",
  visit_type: "Advisory",
  purpose: "Input advisory",
  scheduled_at: "2026-10-16T10:30:00",
  duration_min: 60,
  kebele: null,
  plot_ref: null,
  assigned_by: null,
  physical_status: "Planned",
  ui_status: "Planned",
};

beforeEach(() => {
  globalThis.sessionStorage = new MemoryStorage();
  globalThis.localStorage = new MemoryStorage();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  useAuthStore.getState().signIn({ id: "u", name: "u", email: "u" }, "DA", { accessToken: "t", refreshToken: "r", expiresAt: Date.now() + 600_000 });
});

describe("listVisits", () => {
  it("asks for one day and returns rows with the total", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ data: [apiVisit], meta: { total: 1, limit: 50, start: 0 } })));

    await expect(listVisits({ date: "2026-10-16" })).resolves.toEqual({ items: [apiVisit], total: 1 });
    expect(fetchMock.mock.calls[0][0]).toBe("/v1/da-services/visits?date=2026-10-16");
  });

  it("builds scheduled_at from the backend's scheduled_date and scheduled_time", async () => {
    const { scheduled_at: _gone, ...row } = apiVisit;
    void _gone;
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ data: [{ ...row, scheduled_date: "2026-12-17", scheduled_time: "22:58:00" }, row], meta: { total: 2 } })));

    const { items } = await listVisits();
    expect(items.map((v) => v.scheduled_at)).toEqual(["2026-12-17T22:58:00", null]);
    expect(toVisitRecord(items[0])).toMatchObject({ time: "22:58", scheduledDate: "2026-12-17" });
  });

  it("passes da_id and leaves it out when there is none", async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ data: [], meta: { total: 0 } })));

    await listVisits({ date: "2026-10-16", da_id: "DA-000003" });
    await listVisits({ date: "2026-10-16", da_id: undefined });
    expect(fetchMock.mock.calls[0][0]).toBe("/v1/da-services/visits?date=2026-10-16&da_id=DA-000003");
    expect(fetchMock.mock.calls[1][0]).toBe("/v1/da-services/visits?date=2026-10-16");
  });
});

describe("listLatestVisits", () => {
  const at = (name: string, scheduled_at: string): ApiVisit => ({ ...apiVisit, name, scheduled_at });
  const page = (data: ApiVisit[], total: number) => new Response(JSON.stringify({ data, meta: { total } }));

  it("returns the most recently planned first (highest visit id), up to the limit", async () => {
    fetchMock.mockResolvedValueOnce(
      page([at("DA-VIS-2026-0000009", "2026-12-20 09:00:00"), at("DA-VIS-2026-0000012", "2026-10-03T08:00:00"), at("DA-VIS-2026-0000010", "2026-10-02 10:00:00")], 3),
    );

    const { items, total } = await listLatestVisits({ da_id: "DA-000003" }, 2);
    expect(items.map((v) => v.name)).toEqual(["DA-VIS-2026-0000012", "DA-VIS-2026-0000010"]);
    expect(total).toBe(3);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("/v1/da-services/visits?da_id=DA-000003&limit=500&start=0");
  });

  it("reads page after page until a short one (meta.total is only the page's size)", async () => {
    const full = Array.from({ length: 500 }, (_, i) => at(`DA-VIS-2026-${String(i).padStart(7, "0")}`, "2026-01-01 09:00:00"));
    fetchMock.mockResolvedValueOnce(page(full, 500)).mockResolvedValueOnce(page([at("DA-VIS-2026-0000600", "2026-01-01 09:00:00")], 1));

    const { items, total } = await listLatestVisits({}, 1);
    expect(fetchMock.mock.calls[1][0]).toBe("/v1/da-services/visits?limit=500&start=500");
    expect(items.map((v) => v.name)).toEqual(["DA-VIS-2026-0000600"]);
    expect(total).toBe(501);
  });

  it("lists a picked day by time, earliest first", async () => {
    fetchMock.mockResolvedValueOnce(page([at("DA-VIS-2026-0000012", "2026-12-03 15:00:00"), at("DA-VIS-2026-0000009", "2026-12-03 09:00:00")], 2));
    const { items } = await listLatestVisits({ date: "2026-12-03" }, 10);
    expect(items.map((v) => v.scheduled_at)).toEqual(["2026-12-03 09:00:00", "2026-12-03 15:00:00"]);
  });

  it("keeps a visit that was never scheduled in the list", async () => {
    fetchMock.mockResolvedValueOnce(page([{ ...at("U", "x"), scheduled_at: null, completed_at: "2026-10-05 11:00:00" }], 1));
    const { items } = await listLatestVisits({}, 5);
    expect(toVisitRecord(items[0])).toMatchObject({ id: "U", time: "11:00", scheduledDate: "2026-10-05" });
  });
});

describe("canActOnVisit", () => {
  it("lets a DA act on a visit planned for their own user", () => {
    const visit = { daId: "DA-000003", ownerUser: "Da.User@example.com" };
    expect(canActOnVisit(visit, true, { user: "da.user@example.com" })).toBe(true);
    expect(canActOnVisit(visit, true, { user: "other@example.com" })).toBe(false);
  });

  it("falls back to the DA-ID and leaves officers alone", () => {
    const visit = { daId: "DA-000003" };
    expect(canActOnVisit(visit, true, { user: "da.user@example.com", daId: "DA-000003" })).toBe(true);
    expect(canActOnVisit(visit, true, { daId: "DA-000009" })).toBe(false);
    expect(canActOnVisit(visit, false, {})).toBe(true);
  });

  it("lets a DA act when the owner is unknown (no visit user, no DA-ID on one side); the backend checks the call", () => {
    expect(canActOnVisit({ daId: "DA-000003" }, true, { user: "da.user@example.com" })).toBe(true);
    expect(canActOnVisit({}, true, { user: "da.user@example.com" })).toBe(true);
  });
});

describe("toVisitRecord", () => {
  it("maps an API visit onto a table row", () => {
    expect(toVisitRecord(apiVisit)).toEqual({
      id: "DA-VIS-2026-0000123",
      date: "Oct 16, 2026",
      time: "10:30",
      agent: "DA-000003",
      daId: "DA-000003",
      ownerUser: undefined,
      farmerId: "FRM-000103",
      farmerName: "FRM-000103",
      farmerEmail: "",
      kebele: "—",
      purpose: "Input advisory",
      status: "Planned",
      plotRef: "—",
      durationMin: 60,
      assignedBy: undefined,
      physicalStatus: "Planned",
      scheduledDate: "2026-10-16",
      visitType: "Advisory",
    });
  });

  it("keeps the plot's name as planned beside its id, and no name when none was sent", () => {
    expect(toVisitRecord({ ...apiVisit, plot_ref: "a870f9a5-9639-4aaa-8fb7-631658b1b463", plot_name: " Land ID BLEN-LAND-1 · Owner " })).toMatchObject({ plotRef: "a870f9a5-9639-4aaa-8fb7-631658b1b463", plotName: "Land ID BLEN-LAND-1 · Owner" });
    expect(toVisitRecord({ ...apiVisit, plot_ref: "a870f9a5", plot_name: " " })).not.toHaveProperty("plotName");
  });

  it("shows a cancelled visit as Missed and falls back to the visit type", () => {
    expect(toVisitRecord({ ...apiVisit, ui_status: "Cancelled", purpose: null })).toMatchObject({ status: "Missed", purpose: "Advisory" });
  });
});

describe("startVisit", () => {
  it("posts the check-in with gps and the farmer present", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ data: { ...apiVisit, physical_status: "In progress" } })));
    const body = { gps: { lat: 9.1236, lng: 37.5671, accuracy_m: 8 }, farmer_present: true as const, client_op_id: "op-1" };

    await expect(startVisit("DA-VIS-2026-0000123", body)).resolves.toMatchObject({ physical_status: "In progress" });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/v1/da-services/visits/DA-VIS-2026-0000123/start");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(init!.body as string)).toEqual(body);
  });

  it("offers Start only for planned or confirmed visits", () => {
    expect(canStartVisit({ physicalStatus: "Planned" })).toBe(true);
    expect(canStartVisit({ physicalStatus: "Confirmed" })).toBe(true);
    expect(canStartVisit({ physicalStatus: "In progress" })).toBe(false);
    expect(canStartVisit({})).toBe(false);
  });

  it("offers Start for a future or upcoming visit too", () => {
    const future = { physicalStatus: "Planned", scheduledDate: "2099-01-01" };
    expect(canStartVisit(future)).toBe(true);
    expect(canStartVisit({ ...future, physicalStatus: "Confirmed" })).toBe(true);
  });
});

describe("uploadVisitEvidence", () => {
  it("sends the file, kind and geo-tag as multipart form data", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ data: { name: "ATT-1", kind: "Crop" } }), { status: 201 }));
    const file = new File([new Uint8Array([1, 2, 3])], "plot.jpg", { type: "image/jpeg" });

    await expect(uploadVisitEvidence("DA-VIS-1", { file, kind: "Crop", gps: { lat: 9.1236, lng: 37.5671 } })).resolves.toMatchObject({ name: "ATT-1" });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/v1/da-services/visits/DA-VIS-1/attachments");
    const headers = new Headers(init!.headers);
    // The browser sets the multipart Content-Type with its boundary; a JSON one would break the upload.
    expect(headers.get("Content-Type")).toBeNull();
    expect(headers.get("Authorization")).toBe("Bearer t");
    const form = init!.body as FormData;
    expect((form.get("file") as File).name).toBe("plot.jpg");
    expect([form.get("kind"), form.get("lat"), form.get("lng")]).toEqual(["Crop", "9.1236", "37.5671"]);
  });

  it("leaves the geo-tag out when there is no position", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ data: { name: "ATT-2" } }), { status: 201 }));

    await uploadVisitEvidence("DA-VIS-1", { file: new File(["x"], "deed.pdf"), kind: "Document" });

    const form = fetchMock.mock.calls[0][1]!.body as FormData;
    expect(form.has("lat")).toBe(false);
  });
});

describe("evidence rules", () => {
  it("checks type and size before sending", () => {
    expect(evidenceProblem(new File(["x"], "plot.JPG"))).toBeNull();
    expect(evidenceProblem(new File(["x"], "notes.docx"))).toBe("Use a JPG, PNG, WEBP or PDF file.");
    expect(evidenceProblem(new File([new Uint8Array(10 * 1024 * 1024 + 1)], "big.png"))).toBe("The file is larger than 10 MB.");
  });

  it("allows evidence on open and completed visits only", () => {
    expect(canAddEvidence({ physicalStatus: "In progress" })).toBe(true);
    expect(canAddEvidence({ physicalStatus: "Physical Visit Complete" })).toBe(true);
    expect(canAddEvidence({ physicalStatus: "Cancelled" })).toBe(false);
    expect(canAddEvidence({})).toBe(false);
  });
});

describe("visit detail and outcome", () => {
  it("reads one visit", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ data: { ...apiVisit, timeline: [], attachments: [] } })));

    await expect(fetchVisit("DA-VIS-1")).resolves.toMatchObject({ name: "DA-VIS-2026-0000123", timeline: [] });
    expect(fetchMock.mock.calls[0][0]).toBe("/v1/da-services/visits/DA-VIS-1");
  });

  it("submits the outcome with the next action", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ data: { ...apiVisit, physical_status: "Physical Visit Complete", ui_status: "Completed" } })));
    const body = { observed: "Rust on lower leaves", advice_given: "Spray fungicide", next_action: { type: "Follow-up visit" as const, note: "Check rust", date: "2026-10-22", time: "14:15" }, client_op_id: "op-2" };

    await expect(submitVisitOutcome("DA-VIS-1", body)).resolves.toMatchObject({ ui_status: "Completed" });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/v1/da-services/visits/DA-VIS-1/submit");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(init!.body as string)).toEqual(body);
  });

  it("sends an Advisory visit's answers with the outcome", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ data: { ...apiVisit, ui_status: "Completed" } })));
    const advisory_qa = [{ question: "When to sow teff?", answer: "After the first rains" }, { question: "Which fertiliser?", answer: "" }];

    await submitVisitOutcome("DA-VIS-1", { observed: "Field ready", next_action: { type: "None" }, advisory_qa, client_op_id: "op-3" });

    expect(JSON.parse(fetchMock.mock.calls[0][1]!.body as string).advisory_qa).toEqual(advisory_qa);
  });

  it("offers the outcome once checked in", () => {
    expect(canLogOutcome({ physicalStatus: "In progress" })).toBe(true);
    expect(canLogOutcome({ physicalStatus: "Planned" })).toBe(false);
  });

  it("formats site-local timestamps without shifting them", () => {
    expect(formatVisitTime("2026-10-15T15:48:22.563566")).toBe("15 Oct, 15:48");
    expect(formatVisitTime(null)).toBe("");
  });
});

describe("listFarmerAdvisory", () => {
  const rows = (data: unknown[]) => new Response(JSON.stringify({ data, meta: { total: data.length } }));

  it("returns the question rows with their dates, in the order the API sends them", async () => {
    fetchMock.mockResolvedValueOnce(
      rows([
        { question: "Which seed rate?", answer: "25 kg/ha", creation: "2026-10-20 09:00:00.1", modified: "2026-10-21 11:30:00.2" },
        { question: "Which fertiliser?", answer: null, creation: "2026-10-10 09:00:00.3", modified: "2026-10-10 09:00:00.3" },
      ]),
    );

    await expect(listFarmerAdvisory("FRM-000103")).resolves.toEqual([
      { question: "Which seed rate?", answer: "25 kg/ha", createdAt: "2026-10-20 09:00:00.1", modifiedAt: "2026-10-21 11:30:00.2" },
      { question: "Which fertiliser?", answer: "", createdAt: "2026-10-10 09:00:00.3", modifiedAt: "2026-10-10 09:00:00.3" },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("/v1/da-services/farmers/FRM-000103/advisory?limit=500");
  });

  it("gives nothing for a farmer with no questions", async () => {
    fetchMock.mockResolvedValueOnce(rows([]));
    await expect(listFarmerAdvisory("FRM-000104")).resolves.toEqual([]);
    expect(formatVisitTime("2026-11-17 15:29:29.432267")).toBe("17 Nov, 15:29");
  });
});

describe("reschedule, cancel and weekly report", () => {
  const ok = (data: unknown) => new Response(JSON.stringify({ data }));

  it("returns why a follow-up visit was skipped, with the text for the DA", async () => {
    const follow_up_skipped = { conflicting_visit_id: "DA-VIS-2026-0381308", conflicting_visit_type: "Services", conflicting_visit_status: "Planned", blocked_specializations: ["Services"], plot_ref: "PLOT-F3" };
    fetchMock.mockResolvedValueOnce(ok({ ...apiVisit, physical_status: "Physical Visit Complete", follow_up_task: "DA-TSK-1", follow_up_visit: null, follow_up_skipped }));

    const closed = await submitVisitOutcome("DA-VIS-1", { observed: "x", next_action: { type: "Follow-up visit", date: "2026-11-17", time: "14:15" }, client_op_id: "op-9" });
    expect(closed.follow_up_skipped).toEqual(follow_up_skipped);
    expect(followUpSkippedText(closed.follow_up_skipped!)).toBe("The follow-up visit was not scheduled: visit DA-VIS-2026-0381308 (Services, Planned) already covers this plot. The follow-up task was created.");
    expect(followUpSkippedText({ conflicting_visit_id: "DA-VIS-7" })).toBe("The follow-up visit was not scheduled: visit DA-VIS-7 already covers this plot. The follow-up task was created.");
  });

  it("reschedules with scheduled_date, scheduled_time and reason and returns the new visit", async () => {
    fetchMock.mockResolvedValueOnce(ok({ ...apiVisit, name: "DA-VIS-NEW" }));

    await expect(rescheduleVisit("DA-VIS-1", { date: "2026-10-18", time: "11:00", reason: "Farmer unavailable" })).resolves.toMatchObject({ name: "DA-VIS-NEW" });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/v1/da-services/visits/DA-VIS-1/reschedule");
    expect(JSON.parse(init!.body as string)).toEqual({ scheduled_date: "2026-10-18", scheduled_time: "11:00", reason: "Farmer unavailable" });
  });

  it("cancels with a reason", async () => {
    fetchMock.mockResolvedValueOnce(ok({ ...apiVisit, physical_status: "Cancelled" }));

    await cancelVisit("DA-VIS-1", "Farmer moved");

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/v1/da-services/visits/DA-VIS-1/cancel");
    expect(JSON.parse(init!.body as string)).toEqual({ reason: "Farmer moved" });
  });

  it("asks for a given week, or the current one", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(ok({ week: "2026-W42" })));

    await fetchActivityReport("2026-W42");
    await fetchActivityReport();

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(["/v1/da-services/reports/activity?week=2026-W42", "/v1/da-services/reports/activity"]);
  });

  it("offers reschedule and cancel on visits that are still open", () => {
    expect(canReschedule({ physicalStatus: "Confirmed" })).toBe(true);
    expect(canReschedule({ physicalStatus: "Missed" })).toBe(true);
    expect(canReschedule({ physicalStatus: "In progress" })).toBe(false);
    expect(canCancel({ physicalStatus: "In progress" })).toBe(true);
    expect(canCancel({ physicalStatus: "Physical Visit Complete" })).toBe(false);
  });
});

describe("isOwnVisit", () => {
  it("matches the visit's user against any login id without case, and keeps a visit with no user", async () => {
    const { isOwnVisit } = await import("./api");
    expect(isOwnVisit("Da.User@Example.com", ["u-1", "da.user@example.com"])).toBe(true);
    expect(isOwnVisit("other@example.com", ["u-1", "da.user@example.com"])).toBe(false);
    expect(isOwnVisit(null, ["u-1"])).toBe(true);
  });
});
