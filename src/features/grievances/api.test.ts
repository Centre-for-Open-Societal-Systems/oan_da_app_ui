import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";
import { useAuthStore } from "@/store/useAuthStore";
import {
  caseFromApi,
  fetchGrievance,
  fetchGrievanceOptions,
  grievanceStub,
  ticketUnavailable,
  fetchGrievanceSummary,
  fetchGrievanceTimeline,
  listEveryGrievance,
  listGrievances,
  selfSubmitter,
  toEthiopianMobile,
  submitGrievance,
  toGrievance,
  type ApiGrievance,
  type ApiGrievanceDetail,
  type SubmitGrievanceRequest,
} from "./api";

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

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const fetchMock = vi.fn<typeof fetch>();

const row: ApiGrievance = {
  ticket_number: "GRV-000001",
  status: "In Progress",
  category: "Water & Resources",
  subject: "Canal not cleaned",
  created_at: "2026-09-20T10:00:00Z",
  location: "Kebele 01 Center",
};

const detail: ApiGrievanceDetail = {
  ticket_number: "GRV-000001",
  ticket_id: "GRV-000001",
  status: "In Progress",
  subject: "Canal not cleaned",
  description: "The irrigation canal has not been maintained this season.",
  category: "Water & Resources",
  subcategory: "Canal maintenance problems",
  complainant_name: "Abebe Bikila",
  complainant_role: "Individual Farmer",
  complainant_id: "",
  region: null,
  woreda: "kebele-ET140108101008",
  assigned_to: "officer@isda.gov.et",
  resolution: null,
  resolved_at: null,
  sla_due_date: "2026-09-27T10:00:00Z",
  sla_consumed_percent: 40,
  created_at: null,
  updated_at: null,
};

beforeEach(() => {
  globalThis.sessionStorage = new MemoryStorage();
  globalThis.localStorage = new MemoryStorage();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  useAuthStore.getState().signIn({ id: "u", name: "u", email: "u" }, "DA", { accessToken: "t", refreshToken: "r", expiresAt: Date.now() + 600_000 });
});

describe("listEveryGrievance", () => {
  const page = (rows: number, total: number) => json({ data: { items: Array.from({ length: rows }, (_, i) => ({ ticket_number: `T-${i}`, status: "In Progress" })), pagination: { total_count: total } } });

  it("reads page after page until the service's total is reached, with no limit of its own", async () => {
    // 1,250 tickets: twelve full pages of 100 and one of 50.
    fetchMock.mockImplementation(async (url) => {
      const n = Number(new URL(String(url), "http://x").searchParams.get("page"));
      return page(n <= 12 ? 100 : 50, 1250);
    });

    await expect(listEveryGrievance({ status: "In Progress" })).resolves.toHaveLength(1250);

    expect(fetchMock).toHaveBeenCalledTimes(13);
    const last = new URL(String(fetchMock.mock.calls[12][0]), "http://x").searchParams;
    expect([last.get("page"), last.get("page_size"), last.get("status")]).toEqual(["13", "100", "In Progress"]);
  });

  it("stops at an empty page even when the total says there is more", async () => {
    fetchMock.mockResolvedValueOnce(page(100, 500)).mockResolvedValueOnce(page(0, 500));

    await expect(listEveryGrievance()).resolves.toHaveLength(100);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("makes one call when everything fits on the first page", async () => {
    fetchMock.mockResolvedValueOnce(page(19, 19));

    await expect(listEveryGrievance()).resolves.toHaveLength(19);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("grievances api", () => {
  it("reads options, summary, a page of tickets, one ticket and its timeline", async () => {
    fetchMock
      .mockResolvedValueOnce(json({ data: { categories: [{ code: "005", value: "Water & Resources", label: "Water & Resources", subcategories: ["Canal maintenance problems"] }], grievance_types: [{ grievance_type_id: "GTYPE-1", service_category: "Water & Resources", type_name: "Canal maintenance problems" }], statuses: [{ status: "All", label: "All", order: 1 }, { status: "In Progress", label: "In Progress", order: 5 }], submitter_types: [{ code: "IND", type_name: "Individual Farmer" }, { code: "COOP", type_name: "Cooperative" }] } }))
      .mockResolvedValueOnce(json({ data: { cards: [{ status: "In Progress", label: "In Progress", order: 2, is_open: 1, is_terminal: 0, count: 3 }, { status: "All", label: "All", order: 1, is_open: 0, is_terminal: 0, count: 5 }] } }))
      .mockResolvedValueOnce(json({ data: [row], meta: { page: 1, page_size: 100, total: 3 } }))
      .mockResolvedValueOnce(json({ data: detail }))
      .mockResolvedValueOnce(json({ data: [] }));

    await expect(fetchGrievanceOptions()).resolves.toEqual({
      categories: [{ value: "Water & Resources", label: "Water & Resources", subcategories: [{ value: "Canal maintenance problems", label: "Canal maintenance problems" }] }],
      grievanceTypes: [{ value: "Canal maintenance problems", label: "Canal maintenance problems", category: "Water & Resources" }],
      // "All" and empty statuses are dropped (the summary carries the All card).
      statuses: [{ status: "In Progress", label: "In Progress" }],
      submitterTypes: ["Individual Farmer", "Cooperative"],
    });
    // Summary cards come back sorted by order (All first).
    await expect(fetchGrievanceSummary()).resolves.toMatchObject([{ status: "All" }, { status: "In Progress", count: 3 }]);
    await expect(listGrievances({ pageSize: 100, status: "In Progress" })).resolves.toMatchObject({ items: [row], total: 3 });
    await expect(fetchGrievance("GRV-000001")).resolves.toMatchObject({ sla_consumed_percent: 40 });
    await expect(fetchGrievanceTimeline("GRV-000001")).resolves.toEqual([]);

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/v1/da-services/grievances/options",
      "/v1/da-services/grievances/summary",
      "/v1/da-services/grievances?page=1&page_size=100&sort_by=creation&sort_order=desc&status=In+Progress",
      "/v1/da-services/grievances/GRV-000001",
      "/v1/da-services/grievances/GRV-000001/timeline",
    ]);
  });

  it("shows submitted_on as the submitted date when the service sends it", async () => {
    fetchMock
      .mockResolvedValueOnce(json({ data: { items: [{ ticket_number: "T-2", status: "Submitted", submitted_on: "2026-12-01 09:15:00", creation: "2026-12-02 10:00:00" }], pagination: { total_count: 1 } } }))
      .mockResolvedValueOnce(json({ data: { ticket_number: "T-2", status: "Submitted", submitted_on: "2026-12-01 09:15:00", creation: "2026-12-02 10:00:00", timeline: [] } }));
    expect((await listGrievances()).items[0].created_at).toBe("2026-12-01 09:15:00");
    expect((await fetchGrievance("T-2")).created_at).toBe("2026-12-01 09:15:00");
  });

  it("reads the Grievance Service's payloads as DA Services now passes them through (STG-530)", async () => {
    fetchMock
      .mockResolvedValueOnce(json({ data: { service_categories: [{ category_name: "Schemes", code: "002", sort_order: 2 }, { category_name: "Inputs", code: "001", sort_order: 1 }], grievance_types: [{ grievance_type_id: "GTYPE-00965", service_category: "Inputs", type_name: "Fertilizer Shortage" }], submitter_types: [{ type_name: "Individual Farmer", code: "IND" }], statuses: [{ status: "Submitted", label: "Submitted" }], min_description_length: 20 } }))
      .mockResolvedValueOnce(json({ data: { items: [{ ticket_number: "T-1", status: "Submitted", service_category: "Inputs", grievance_type_name: "Fertilizer Shortage", submitter_name: "Abebe Bikila", farmer_id: "FRM-000123", creation: "2026-10-27T10:00:00Z", modified: "2026-10-28T10:00:00Z", administrative_unit: "Kebele 01 Center" }], pagination: { total_count: 41 } } }))
      .mockResolvedValueOnce(json({ data: { ticket_number: "T-1", status: "Submitted", description: "The voucher never arrived.", service_category: "Inputs", grievance_type: "FERTILIZER_SHORTAGE", grievance_type_name: "Fertilizer Shortage", submitter: { name: "Abebe Bikila", submitter_type: "Individual Farmer", farmer_id: "FRM-000123" }, sla: { sla_due_date: "2026-11-10T00:00:00Z", is_paused: false }, timeline: [{ entry_type: "submission", body: "filed", author_name: "Abebe Bikila", created_on: "2026-10-27T10:00:00Z" }] } }))
      .mockResolvedValueOnce(json({ data: { ticket_number: "T-1", timeline: [{ entry_type: "note", body: "Checked", author_role: "Supervisor", created_on: "2026-10-28T09:00:00Z" }] } }));

    await expect(fetchGrievanceOptions()).resolves.toMatchObject({
      categories: [{ value: "Inputs", label: "Inputs", subcategories: [] }, { value: "Schemes", label: "Schemes", subcategories: [] }],
      grievanceTypes: [{ value: "Fertilizer Shortage", label: "Fertilizer Shortage", category: "Inputs" }],
      submitterTypes: ["Individual Farmer"],
      minDescriptionLength: 20,
    });
    await expect(listGrievances()).resolves.toEqual({
      items: [{ ticket_number: "T-1", status: "Submitted", category: "Inputs", subject: "Fertilizer Shortage", complainant_name: "Abebe Bikila", created_at: "2026-10-27T10:00:00Z", updated_at: "2026-10-28T10:00:00Z", location: "Kebele 01 Center", farmer_id: "FRM-000123" }],
      total: 41,
    });
    await expect(fetchGrievance("T-1")).resolves.toMatchObject({
      subject: "Fertilizer Shortage",
      subcategory: "Fertilizer Shortage",
      category: "Inputs",
      complainant_name: "Abebe Bikila",
      complainant_role: "Individual Farmer",
      sla_due_date: "2026-11-10T00:00:00Z",
      created_at: "2026-10-27T10:00:00Z",
      timeline: [{ timestamp: "2026-10-27T10:00:00Z", action: "submission", actor: "Abebe Bikila", detail: "filed" }],
    });
    await expect(fetchGrievanceTimeline("T-1")).resolves.toEqual([{ timestamp: "2026-10-28T09:00:00Z", action: "note", actor: "Supervisor", detail: "Checked" }]);
  });

  it("submits a grievance with the service's create body", async () => {
    fetchMock.mockResolvedValueOnce(json({ data: { ticket_id: null, ticket_number: null, sync_state: "pending", queue_ref: "EVT-1", message: "queued" } }, 201));
    const body: SubmitGrievanceRequest = {
      subject: "Canal not cleaned",
      description: "The irrigation canal has not been maintained this season.",
      raised_for: "Self",
      submitter_type: "Individual Farmer",
      submitter_name: "Abebe Bikila",
      contact_mobile: "0911000000",
      // Optional: sent as it is when the submitter gave one (backend PR #202).
      contact_email: "farmer@example.com",
      administrative_area: "kebele-ET140108101008",
      administrative_unit: "Kebele 01 Center",
      service_category: "Water & Resources",
      grievance_type: "Canal maintenance problems",
      desired_outcome: "Canal cleaned before the next irrigation cycle",
      consent_given: 1,
      is_anonymous: 0,
      client_op_id: "op-1",
    };

    await expect(submitGrievance(body)).resolves.toMatchObject({ ticket_id: null, ticket_number: null, sync_state: "pending" });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/v1/da-services/grievances");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(init!.body as string)).toEqual(body);

    // With attachments (a voice note): multipart, the same fields as text plus each file under "files".
    fetchMock.mockResolvedValueOnce(json({ data: { ticket_number: "0-004-000F-0", sync_state: "synced" } }, 201));
    const voice = new File([new Uint8Array([0xff, 0xfb, 0x90])], "note.mp3", { type: "audio/mpeg" });
    await expect(submitGrievance({ ...body, farmer_id: undefined }, [voice])).resolves.toMatchObject({ ticket_number: "0-004-000F-0" });
    const form = fetchMock.mock.calls[1][1]!.body as FormData;
    expect(form).toBeInstanceOf(FormData);
    expect(form.get("subject")).toBe(body.subject);
    expect(form.get("consent_given")).toBe("1");
    expect(form.get("client_op_id")).toBe("op-1");
    expect(form.has("farmer_id")).toBe(false);
    expect((form.getAll("files")[0] as File).name).toBe("note.mp3");
    // A voice note skips the service's duplicate check; a photo alone does not.
    expect(form.get("skip_duplicate_check")).toBe("1");

    fetchMock.mockResolvedValueOnce(json({ data: { ticket_number: "0-004-0010-0" } }, 201));
    await submitGrievance(body, [new File(["x"], "photo.jpg", { type: "image/jpeg" })]);
    expect((fetchMock.mock.calls[2][1]!.body as FormData).has("skip_duplicate_check")).toBe(false);
  });

  it("reads the status PIN of a sensitive grievance only", async () => {
    const body = { subject: "Staff conduct" } as SubmitGrievanceRequest;
    fetchMock.mockResolvedValueOnce(json({ data: { ticket_number: "0-004-0010-0", is_sensitive: true, status_pin: 230475 } }, 201));
    await expect(submitGrievance(body)).resolves.toMatchObject({ is_sensitive: true, status_pin: "230475" });

    // Not sensitive: no PIN, even when the answer carries one.
    fetchMock.mockResolvedValueOnce(json({ data: { ticket_number: "0-004-0011-0", is_sensitive: false, status_pin: "111111" } }, 201));
    await expect(submitGrievance(body)).resolves.toMatchObject({ is_sensitive: false, status_pin: null });

    fetchMock.mockResolvedValueOnce(json({ data: { ticket_number: "0-004-0012-0" } }, 201));
    await expect(submitGrievance(body)).resolves.toMatchObject({ is_sensitive: false, status_pin: null });
  });
});

describe("mapping", () => {
  it("maps a ticket onto a table row", () => {
    expect(toGrievance({ ...row, farmer_id: " FRM-0001 " })).toMatchObject({
      ticketId: "GRV-000001",
      farmerId: "FRM-0001",
      title: "Canal not cleaned",
      category: "Water & Resources",
      status: "In Progress",
      location: "Kebele 01 Center",
      raisedBy: "DA",
      fromApi: true,
    });
  });

  it("builds the case thread, submitter and SLA from the detail and timeline", () => {
    const c = caseFromApi(toGrievance(row), detail, [
      { timestamp: "2026-09-20T10:00:00Z", action: "submission", actor: "Abebe Bikila", detail: "Canal not cleaned" },
      { timestamp: "2026-09-21T08:00:00Z", action: "assignment", actor: "Woreda office", detail: "To inputs desk" },
    ]);
    // The timeline's own "submission" entry is dropped (we synthesise the submission block from the description).
    // Latest first: the assignment (21 Sep) comes before the submission.
    expect(c.thread.map((m) => m.kind)).toEqual(["event", "submission"]);
    expect(c.grievance).toMatchObject({ status: "In Progress", type: "Canal maintenance problems" });
    expect(c.submitter).toMatchObject({ name: "Abebe Bikila", kind: "Individual Farmer" });
    expect(c.sla.consumedPct).toBe(40);
  });

  it("carries the original ticket of a duplicate", () => {
    expect(toGrievance({ ...row, status: "Duplicate", duplicate_of: "3-001-002A-0" }).duplicateOf).toBe("3-001-002A-0");
    expect(toGrievance(row).duplicateOf).toBeUndefined();
    // From the detail when the row has none, and from the row when the detail has none.
    expect(caseFromApi(toGrievance(row), { ...detail, duplicate_of: "3-001-002A-0" }, []).grievance.duplicateOf).toBe("3-001-002A-0");
    expect(caseFromApi(toGrievance({ ...row, duplicate_of: "3-001-002A-0" }), detail, []).grievance.duplicateOf).toBe("3-001-002A-0");
    expect(caseFromApi(toGrievance(row), detail, []).grievance.duplicateOf).toBeUndefined();
  });

  it("says why a ticket cannot be shown", () => {
    expect(ticketUnavailable(new ApiError("Forbidden", 403))).toBe("You can't view this ticket: it is outside your area.");
    expect(ticketUnavailable(new ApiError("Not found", 404))).toBe("This ticket was not found.");
    // Any other failure keeps its own message.
    expect(ticketUnavailable(new ApiError("Service down", 503))).toBeNull();
    expect(ticketUnavailable(new Error("offline"))).toBeNull();
  });

  it("opens a ticket known only by its number, filled from the detail", () => {
    const stub = grievanceStub("GRV-000001");
    expect(stub).toMatchObject({ ticketId: "GRV-000001", fromApi: true });
    expect(caseFromApi(stub, detail, []).grievance).toMatchObject({ ticketId: "GRV-000001", status: "In Progress", title: detail.subject });
  });
});

describe("selfSubmitter", () => {
  it("reads the submitter from the DA record", () => {
    expect(selfSubmitter({ full_name: " Abebe Kebede ", phone: "0911000000", woreda: "ET030403", kebele_name: "Kebele 01" }, "abebe@moa.gov.et")).toEqual({
      name: "Abebe Kebede",
      mobile: "0911000000",
    });
  });

  it("falls back to the account name and leaves what the record lacks empty", () => {
    expect(selfSubmitter(null, "Abebe")).toEqual({ name: "Abebe", mobile: "" });
  });

  it("accepts mobile when the record has no phone", () => {
    expect(selfSubmitter({ mobile: "0922000000" }).mobile).toBe("0922000000");
  });
});

describe("toEthiopianMobile", () => {
  it("writes an Ethiopian mobile with +251", () => {
    for (const input of ["0911234567", "911234567", "251911234567", "+251 911 234 567", "+251-911-234-567"]) expect(toEthiopianMobile(input)).toBe("+251911234567");
    expect(toEthiopianMobile("0712345678")).toBe("+251712345678");
  });

  it("refuses what is not one", () => {
    for (const input of ["9876543211", "98765432", "0811234567", "+919876543211", ""]) expect(toEthiopianMobile(input)).toBeNull();
  });
});
