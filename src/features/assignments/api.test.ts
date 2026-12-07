import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "@/store/useAuthStore";
import { assignAgent, assignFarmer, fetchCoverage, formatAssignmentDate, listAssignments, listFarmerAssignments, toAgentAssignment, type ApiAssignmentRow } from "./api";
import { areaLabel, listGeo } from "./api";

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

const row: ApiAssignmentRow = {
  da_id: "DA-000001",
  agent: "Tadesse Alemu",
  region: "ET04",
  woreda: "ET04-W01",
  kebele: "ET04-W01-K01",
  kebele_name: "Bako 01",
  farmers: 248,
  status: "Active",
  assignment_status: "Effective",
  assignment_id: "DA-ASG-0001",
  effective_date: "2026-10-20",
  geofence: "In-boundary",
  geofence_reason: null,
  mode: "Automatic",
  assigned_by: "sup.demo@da.local",
  flagged: null,
};

beforeEach(() => {
  globalThis.sessionStorage = new MemoryStorage();
  globalThis.localStorage = new MemoryStorage();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  useAuthStore.getState().signIn({ id: "u", name: "u", email: "u" }, "Supervisor", { accessToken: "t", refreshToken: "r", expiresAt: Date.now() + 600_000 });
});

describe("assignments api", () => {
  it("lists the Woreda's agents with the summary", async () => {
    const summary = { agents: 1, unassigned: 0, on_leave: 0, flagged: 0 };
    fetchMock.mockResolvedValueOnce(json({ data: [row], meta: { total: 1, limit: 500, start: 0, summary } }));

    await expect(listAssignments()).resolves.toEqual({ rows: [row], total: 1, summary });
    expect(fetchMock.mock.calls[0][0]).toBe("/v1/da-services/assignments?limit=500");
  });

  it("lists one geo level under its parent's code, in a single call", async () => {
    const zone = { id: "ET1202", code: "ET1202", name: "Agnewak", field_name: "zone", parent: "ET12", sort_order: 0 };
    fetchMock.mockResolvedValueOnce(json({ status: "success", data: [zone], meta: { current_page: 1, total_pages: 1, total: 1 } }));

    await expect(listGeo({ fieldName: "zone", parent: "ET12" })).resolves.toEqual([zone]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("/v1/da-services/get_master_data?data_type=geo&field_name=zone&parent=ET12");
  });

  it("asks for coverage", async () => {
    fetchMock.mockImplementation(async () => json({ data: {} }));

    await fetchCoverage();
    await fetchCoverage("ET04-W01");

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/v1/da-services/assignments/coverage",
      "/v1/da-services/assignments/coverage?woreda=ET04-W01",
    ]);
  });

  it("lists the farmer assignments of one DA", async () => {
    const row = { id: "FA-2026-0000001", region: "ET04", zone: "ET0401", woreda: "ET04-W01", kebele: "ET04-W01-K01", agent: "da1@x", da_id: "DA-000001", agent_name: "Tadesse Alemu", farmer_id: "38ef1bcb", farmer_name: "Aster Mulugeta", assigned_by: "sup@x", assigned_at: "2026-12-04 10:00:00" };
    fetchMock.mockResolvedValueOnce(json({ data: { assignments: [row], total: 1, page: { limit: 500, start: 0 } } }));
    await expect(listFarmerAssignments({ daId: "DA-000001" })).resolves.toEqual({ rows: [row], total: 1 });
    expect(fetchMock.mock.calls[0][0]).toBe("/v1/da-services/farmer-assignments?da_id=DA-000001&limit=500&start=0");
  });

  it("lists a DA's own farmer assignments by their User, and reads a plain list too", async () => {
    const row = { id: "FA-1", agent: "da1@iam.internal", da_id: "DA-1", farmer_id: "FR-1", farmer_name: "Abebe", agent_name: "Hana", assigned_by: "sup@x", assigned_at: "2026-12-05 10:00:00", region: "R", zone: "Z", woreda: "W", kebele: "K" };
    fetchMock.mockResolvedValueOnce(json({ data: [row], meta: { total: 1 } }));
    await expect(listFarmerAssignments({ agent: "da1@iam.internal", search: " Abebe " })).resolves.toEqual({ rows: [row], total: 1 });
    expect(fetchMock.mock.calls[0][0]).toBe("/v1/da-services/farmer-assignments?agent=da1%40iam.internal&search=Abebe&limit=500&start=0");
  });

  it("posts an assignment", async () => {
    fetchMock.mockResolvedValueOnce(json({ data: { name: "DA-ASG-0002", state: "Effective", geofence_result: "Not checked" } }, 201));
    const body = { user: "da1@example.org", kebele: "ET04-W01-K01", region: "ET04", zone: "ET0401", woreda: "ET04-W01", effective_date: "2026-10-20", reason: "Coverage gap", client_op_id: "op-1" };

    await expect(assignAgent(body)).resolves.toMatchObject({ state: "Effective" });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/v1/da-services/assignments");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(init!.body as string)).toEqual(body);
  });

  it("reads the assign answer in the list-row shape the backend returns", async () => {
    fetchMock.mockResolvedValueOnce(json({ data: { da_id: "DA-000001", agent: "Marta Bekele", kebele: "ET04-W01-K03", woreda: "ET04-W01", farmers: 120, status: "Active", assignment_status: "Flagged", assignment_id: "DA-KAS-2026-0000009", effective_date: "2026-12-10", geofence: "Out-of-bounds", geofence_reason: null, mode: "Automatic", assigned_by: "Abebe Kebede", flagged: { reason: "2.4 km outside" } } }, 201));
    const body = { user: "da1@example.org", kebele: "ET04-W01-K03", effective_date: "2026-12-10", reason: "Coverage gap", client_op_id: "op-2" };
    await expect(assignAgent(body)).resolves.toMatchObject({ name: "DA-KAS-2026-0000009", state: "Flagged", geofence_result: "Out-of-bounds", geofence_reason: "2.4 km outside", mode: "Automatic", effective_date: "2026-12-10" });
  });

  it("assignFarmer POSTs the area chain, agent and farmer to /farmer-assignments", async () => {
    const body = { region: "ET04", zone: "ET0401", woreda: "ET04-W01", kebele: "ET04-W01-K01", da_id: "DA-000001", farmer_id: "38ef1bcb", farmer_name: "Aster Mulugeta" };
    fetchMock.mockResolvedValueOnce(json({ data: { ...body, id: "FA-2026-0000001", agent: "da1@x", agent_name: "Tadesse Alemu", assigned_by: "sup@x", assigned_at: "2026-12-04 10:00:00" } }, 201));
    await expect(assignFarmer(body)).resolves.toMatchObject({ id: "FA-2026-0000001" });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/v1/da-services/farmer-assignments");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(init!.body as string)).toEqual(body);
  });
});

describe("toAgentAssignment", () => {
  it("shows names and keeps codes for the form", () => {
    expect(toAgentAssignment(row, { "ET04-W01": "Bako Tibe" })).toEqual({
      assignmentId: "DA-ASG-0001",
      daId: "DA-000001",
      agent: "Tadesse Alemu",
      woreda: "Bako Tibe",
      woredaCode: "ET04-W01",
      kebele: "Bako 01",
      kebeleCode: "ET04-W01-K01",
      farmers: 248,
      status: "Active",
      assignmentStatus: "Effective",
      effectiveDate: "20 Oct 2026",
      effectiveIso: "2026-10-20",
      geofence: "In-boundary",
      geofenceReason: undefined,
      mode: "Automatic",
      assignedBy: "sup.demo@da.local",
    });
  });

  it("handles an unassigned DA and a pending flag", () => {
    const unassigned = toAgentAssignment({ ...row, kebele: null, kebele_name: null, farmers: null, effective_date: null, status: "Unassigned", assignment_status: "Flagged", flagged: { assignment_id: "A", kebele: "K", kebele_name: "Bako 02", effective_date: null, reason: "2.4 km outside" } });
    expect(unassigned).toMatchObject({ kebele: null, farmers: 0, effectiveDate: "—", geofenceReason: "2.4 km outside" });
  });

  it("formats dates", () => {
    expect(formatAssignmentDate("2026-10-20")).toBe("20 Oct 2026");
    expect(formatAssignmentDate(null)).toBe("—");
  });
});

describe("scope area helpers", () => {
  it("labels known codes with their name and leaves other values alone", () => {
    const names = { ET04: "Oromia", ET010101: "Tahtay Adiyabo" };
    expect(areaLabel(names, "ET04")).toBe("Oromia (ET04)");
    expect(areaLabel(names, "ET010101")).toBe("Tahtay Adiyabo (ET010101)");
    expect(areaLabel(names, "Bako Tibe")).toBe("Bako Tibe");
    expect(areaLabel(names, "")).toBe("—");
  });
});
