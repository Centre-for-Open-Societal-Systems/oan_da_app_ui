import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetSharedReads } from "@/lib/sharedRead";
import { agentEmail, apiAgentToAgent, describeImportException, importStatusLabel, listAllImportExceptions, fetchMyTeamTree, includeAttendanceFor, listAgents, listDaAgents } from "./api";

const { authRequest } = vi.hoisted(() => ({ authRequest: vi.fn() }));
vi.mock("@/features/auth", () => ({ authRequest }));

const row = (i: number, at: string) => ({ id: `e${i}`, exception_type: "DUPLICATE_IDENTITY", name: `Row ${i}`, created_at: at });
const page = (rows: unknown[], total: number) => ({ data: rows, meta: { total } });

beforeEach(() => {
  authRequest.mockReset();
  resetSharedReads();
});

describe("importStatusLabel", () => {
  it("says the registry has the file, not that it was processed", () => {
    expect(importStatusLabel("Queued")).toBe("Sent to registry");
    expect(importStatusLabel("Completed")).toBe("Sent to registry");
    expect(importStatusLabel("Failed")).toBe("Failed");
  });
});

describe("describeImportException", () => {
  it("reads a registry time without a zone as UTC", () => {
    const utc = Date.UTC(2026, 10, 3, 15, 57, 43);
    expect(describeImportException(row(1, "2026-11-03 15:57:43.123456")).raisedAtMs).toBe(utc + 123);
    expect(describeImportException(row(2, "2026-11-03T15:57:43")).raisedAtMs).toBe(utc);
  });

  it("keeps a time that names its zone", () => {
    expect(describeImportException(row(1, "2026-11-03T21:27:43+05:30")).raisedAtMs).toBe(Date.UTC(2026, 10, 3, 15, 57, 43));
  });

  it("has safe defaults for a row without the usual fields", () => {
    expect(describeImportException({}, 4)).toMatchObject({ id: "exception-5", kind: "Import exception", name: "Unknown agent", detail: "The registry gave no reason.", raisedAtMs: 0 });
  });
});

describe("listAllImportExceptions", () => {
  it("reads every page and orders newest first", async () => {
    const first = Array.from({ length: 50 }, (_, i) => row(i, "2026-11-03T10:00:00"));
    authRequest.mockResolvedValueOnce(page(first, 51)).mockResolvedValueOnce(page([row(50, "2026-11-03T12:00:00")], 51));

    const result = await listAllImportExceptions();

    expect(authRequest).toHaveBeenCalledTimes(2);
    expect(authRequest.mock.calls[1][0]).toContain("page=2");
    expect(result.items).toHaveLength(51);
    expect(result.items[0].id).toBe("e50");
    expect(result.truncated).toBe(false);
  });

  it("says so when the page limit stops it early", async () => {
    authRequest.mockResolvedValue(page(Array.from({ length: 50 }, (_, i) => row(i, "2026-11-03T10:00:00")), 500));
    const result = await listAllImportExceptions(2);
    expect(authRequest).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ total: 500, truncated: true });
  });
});

describe("apiAgentToAgent", () => {
  it("prefers names and marks the record as coming from the registry", () => {
    const agent = apiAgentToAgent({ da_id: "DA-1", full_name: "QA Rakesh Test", woreda: "ET120205", woreda_name: "Dima (Gm)", approval_status: "Published", farmer_count: null } as Parameters<typeof apiAgentToAgent>[0]);
    expect(agent).toMatchObject({ daId: "DA-1", fullName: "QA Rakesh Test", woreda: "Dima (Gm)", farmerCount: 0, moaPublication: "Published", source: "DA Registry" });
  });
});

describe("listDaAgents", () => {
  const row = { name: "x@iam.internal", user: "x@iam.internal", full_name: "Abebe", da_id: "DA-000001", designation: "Agent", region: "ET04", zone: "ET04-Z01", woreda: "ET04-W01", kebele: "ET04-W01-K03", specialisation: "SP-1", mobile_number: "0911", farmer_count: 3, parent_da_hierarchy: "p", is_group: 0 };

  it("POSTs the search, the codes per filter, the paging and the attendance flag", async () => {
    authRequest.mockResolvedValueOnce({ data: [row], meta: { total: 7 } });

    await listDaAgents({ search: "DA-0000", filters: { kebele: ["ET04-W01-K03"] }, limit: 20, start: 20, includeAttendance: true });

    const [path, init] = authRequest.mock.calls[0] as [string, { method: string; body: Record<string, unknown> }];
    expect(path).toBe("/da-services/da-agents");
    expect(init.method).toBe("POST");
    expect(init.body).toEqual({ region: [], zone: [], woreda: [], kebele: ["ET04-W01-K03"], specialisation: [], user: [], da_id: [], search: "DA-0000", limit: 20, start: 20, include_attendance: true });
  });

  it("sends the Zone and marks the POST as a read, so it does not clear the shared GETs", async () => {
    authRequest.mockResolvedValueOnce({ data: [row], meta: { total: 1 } });
    await listDaAgents({ filters: { region: ["ET04"], zone: ["ET04-Z01"] }, includeAttendance: false });
    const [, init] = authRequest.mock.calls[0] as [string, { body: Record<string, unknown>; read?: boolean }];
    expect(init.body).toMatchObject({ region: ["ET04"], zone: ["ET04-Z01"] });
    expect(init.read).toBe(true);
  });

  it("sends the attendance flag off when it is not asked for", async () => {
    authRequest.mockResolvedValueOnce({ data: [row], meta: { total: 1 } });
    await listDaAgents({ includeAttendance: false });
    expect((authRequest.mock.calls[0][1] as { body: Record<string, unknown> }).body.include_attendance).toBe(false);
  });

  it("maps a row to the agent shape, with the attendance only when the flag sent it", async () => {
    authRequest.mockResolvedValueOnce({ data: [{ ...row, check_in: "08:05:00", check_out: null }], meta: { total: 1 } });
    const { agents, total } = await listDaAgents({ includeAttendance: true });
    expect(total).toBe(1);
    expect(agents[0]).toMatchObject({ da_id: "DA-000001", full_name: "Abebe", kebele: "ET04-W01-K03", phone: "0911", farmer_count: 3, check_in: "08:05:00", check_out: null });

    authRequest.mockResolvedValueOnce({ data: [row], meta: { total: 1 } });
    const plain = await listDaAgents({ includeAttendance: false });
    expect("check_in" in plain.agents[0]).toBe(false);
  });

  it("shares one call for the same request while it is in flight", async () => {
    authRequest.mockResolvedValueOnce({ data: [row], meta: { total: 1 } });
    const [a, b] = await Promise.all([listDaAgents({ includeAttendance: true, limit: 50 }), listDaAgents({ includeAttendance: true, limit: 50 })]);
    expect(authRequest).toHaveBeenCalledTimes(1);
    expect(a).toEqual(b);
    // Once settled, the next read is a fresh call.
    authRequest.mockResolvedValueOnce({ data: [row], meta: { total: 1 } });
    await listDaAgents({ includeAttendance: true, limit: 50 });
    expect(authRequest).toHaveBeenCalledTimes(2);
  });

  it("gives an empty list for a response without data", async () => {
    authRequest.mockResolvedValueOnce({ data: null });
    expect(await listDaAgents({ includeAttendance: false })).toEqual({ agents: [], total: 0 });
  });
});

describe("includeAttendanceFor", () => {
  it("is on for the Supervisor and the Admin only", () => {
    expect(["Supervisor", "Admin"].map(includeAttendanceFor)).toEqual([true, true]);
    expect(["DA", "Executive", "CommsOfficer", null].map(includeAttendanceFor)).toEqual([false, false, false, false]);
  });
});

describe("fetchMyTeamTree", () => {
  it("reads the team tree from /agents/my-team/tree", async () => {
    const tree = { name: "sup@x", user: "sup@x", full_name: "Sup", designation: null, region: null, zone: null, woreda: null, kebele: null, is_group: true, da_id: null, reports: [] };
    authRequest.mockResolvedValueOnce({ data: { team: "peers", tree } });
    expect(await fetchMyTeamTree()).toEqual({ team: "peers", tree });
    expect(authRequest.mock.calls[0][0]).toBe("/da-services/agents/my-team/tree");
  });

  it("reads no node as an empty tree", async () => {
    authRequest.mockResolvedValueOnce({ data: { team: "none", tree: null } });
    expect(await fetchMyTeamTree()).toEqual({ team: "none", tree: null });
  });
});

describe("listAgents", () => {
  it("sends several values per filter comma-separated and returns the facets", async () => {
    const facets = { region: [{ value: "ET04", label: "Oromia", count: 2 }] };
    authRequest.mockResolvedValueOnce({ data: { agents: [], total: 0, facets } });

    const result = await listAgents({ search: "abe", filters: { region: ["ET04", "ET03"], approval_status: ["Published"] }, limit: 25 });

    const params = new URLSearchParams((authRequest.mock.calls[0][0] as string).split("?")[1]);
    expect(params.get("region")).toBe("ET04,ET03");
    expect(params.get("approval_status")).toBe("Published");
    expect(params.get("search")).toBe("abe");
    expect(params.get("limit")).toBe("25");
    expect(result.facets).toEqual(facets);
  });

  it("keeps the single-value parameters other screens use", async () => {
    authRequest.mockResolvedValueOnce({ data: { agents: [], total: 0 } });

    const result = await listAgents({ woreda: "ET04-W01", activeStatus: "Active" });

    const params = new URLSearchParams((authRequest.mock.calls[0][0] as string).split("?")[1]);
    expect(params.get("woreda")).toBe("ET04-W01");
    expect(params.get("active_status")).toBe("Active");
    expect(result.facets).toEqual({});
  });

  it("lets the filters win over a single value of the same field", async () => {
    authRequest.mockResolvedValueOnce({ data: { agents: [], total: 0 } });
    await listAgents({ woreda: "ET04-W01", filters: { woreda: ["ET03-W02"] } });
    expect(new URLSearchParams((authRequest.mock.calls[0][0] as string).split("?")[1]).get("woreda")).toBe("ET03-W02");
  });
});

describe("agentEmail", () => {
  it("uses the list row's portal user first, without another call", async () => {
    expect(await agentEmail({ da_id: "DA-1", user: "da1@x.et", email: null })).toBe("da1@x.et");
    expect(authRequest).not.toHaveBeenCalled();
  });

  it("uses the list row's email when it has one, without another call", async () => {
    expect(await agentEmail({ da_id: "DA-1", email: "a@x.et" })).toBe("a@x.et");
    expect(authRequest).not.toHaveBeenCalled();
  });

  it("reads the DA's own record when the list row has no email (GET /agents rows carry none)", async () => {
    authRequest.mockResolvedValueOnce({ data: { da_id: "DA-4859106352", email: "yash99@gmail.com" } });
    expect(await agentEmail({ da_id: "DA-4859106352" })).toBe("yash99@gmail.com");
    expect(authRequest).toHaveBeenCalledWith("/da-services/agents/DA-4859106352");
  });

  it("falls back to the record's portal user", async () => {
    authRequest.mockResolvedValueOnce({ data: { da_id: "DA-3", user: "da3@x.et", email: null } });
    expect(await agentEmail({ da_id: "DA-3" })).toBe("da3@x.et");
  });

  it("is null when the record has no user or email either", async () => {
    authRequest.mockResolvedValueOnce({ data: { da_id: "DA-2", email: null } });
    expect(await agentEmail({ da_id: "DA-2", email: null })).toBeNull();
  });
});
