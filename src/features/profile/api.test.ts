import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "@/store/useAuthStore";
import { fetchFarmerUpdateStatus, listFarmerLinks, retryFarmerUpdate, updateFarmer } from "@/features/farmers";
import { retryGrievanceSync } from "@/features/grievances";
import { changedFields, changeRows, describeProfileError, fetchAgentProfile, fetchMyProfile, fetchProfileDocument, isPendingChange, listChangeRequests, profileFieldLabel, submitChangeRequest } from "./api";
import { profileCertificates } from "./certificates";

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

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const fetchMock = vi.fn<typeof fetch>();
const sentBody = (call: number) => JSON.parse(fetchMock.mock.calls[call][1]!.body as string);
const call = (n: number) => ({ url: fetchMock.mock.calls[n][0] as string, method: fetchMock.mock.calls[n][1]!.method });

beforeEach(() => {
  globalThis.sessionStorage = new MemoryStorage();
  globalThis.localStorage = new MemoryStorage();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  useAuthStore.getState().signIn({ id: "u", name: "User", email: "u@x" }, "DA", { accessToken: "token", refreshToken: "r", expiresAt: Date.now() + 600_000 });
});

describe("my profile", () => {
  it("reads GET /profile/my_profile and fills the lists that may be missing", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { status: "success", data: { profile: { da_id: "DA-1", full_name: "Abebe", internal_record_id: "r-1" }, validation: { record_found: true, record_status: "ACTIVE", is_active: true } } }));

    const my = await fetchMyProfile();

    expect(call(0)).toEqual({ url: "/v1/da-services/profile/my_profile", method: "GET" });
    expect(my.profile).toMatchObject({ da_id: "DA-1", internal_record_id: "r-1", qualifications: [], family_members: [] });
    expect(my.pending_requests).toEqual([]);
    expect(my.validation?.is_active).toBe(true);
  });

  it("asks for a certificate link by document_id", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { data: { document_id: "doc 1", name: "Diploma", url: "https://files/x" } }));

    await expect(fetchProfileDocument("doc 1")).resolves.toMatchObject({ url: "https://files/x" });

    expect(call(0).url).toBe("/v1/da-services/profile/documents/doc%201");
  });

  it("reads another DA's profile and asks for their certificate with da_id", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { data: { profile: { da_id: "DA-9", qualifications: [{ id: "q1", certificates: [{ document_id: "d1", name: "Diploma" }] }] } } }));
    fetchMock.mockResolvedValueOnce(json(200, { data: { document_id: "d1", url: "https://files/d1" } }));

    const other = await fetchAgentProfile("DA-9");
    await fetchProfileDocument("d1", "DA-9");

    expect(call(0)).toEqual({ url: "/v1/da-services/profile/agents/DA-9", method: "GET" });
    expect(other.profile.family_members).toEqual([]);
    expect(profileCertificates(other.profile.qualifications ?? [])).toMatchObject([{ id: "d1", title: "Diploma" }]);
    expect(call(1).url).toBe("/v1/da-services/profile/documents/d1?da_id=DA-9");
  });

  it("shows the backend's 404 message and a generic text when the registry is not configured", async () => {
    fetchMock.mockResolvedValueOnce(json(404, { status: "error", code: "NOT_FOUND", message: "Your account is not linked to a DA Registry record." }));
    fetchMock.mockResolvedValueOnce(json(500, { status: "error", code: "DA_REGISTRY_NOT_CONFIGURED", message: "DA_REGISTRY_URL is not set" }));

    const notLinked = await fetchMyProfile().catch((e: unknown) => e);
    const notConfigured = await fetchMyProfile().catch((e: unknown) => e);

    expect(describeProfileError(notLinked)).toBe("Your account is not linked to a DA Registry record.");
    expect(describeProfileError(notConfigured)).toBe("Your profile could not be loaded right now. Try again later.");
  });
});

describe("profile change requests", () => {
  it("submits one section and action with the DA's user_id, the old and new values, the reason and client_op_id", async () => {
    fetchMock.mockResolvedValueOnce(json(201, { data: { name: "DA-PCR-1", status: "Pending" } }));

    const changes = [{ property: "mobile", old: "0921562251", new: "+251911000111" }];
    await submitChangeRequest({ userId: "da1@iam.internal", section: "Contact", action: "update", changes, reason: "New SIM card", clientOpId: "op-1" });

    expect(call(0)).toEqual({ url: "/v1/da-services/profile/change-requests", method: "POST" });
    expect(sentBody(0)).toEqual({ user_id: "da1@iam.internal", section: "Contact", action: "update", changes, reason: "New SIM card", client_op_id: "op-1" });
  });

  it("leaves an empty reason out", async () => {
    fetchMock.mockResolvedValueOnce(json(201, { data: { name: "DA-PCR-2" } }));

    await submitChangeRequest({ userId: "u", section: "Identity", action: "update", changes: [{ property: "marital_status", old: null, new: "MARRIED" }], clientOpId: "op-2" });

    expect(sentBody(0)).not.toHaveProperty("reason");
  });

  it("lists by status, the DA's user and the caller's own, and reads meta.total", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { data: [{ name: "DA-PCR-1" }], meta: { total: 4 } }));

    await expect(listChangeRequests({ status: ["Pending", "Approved"], userId: "da1@iam.internal", mine: true })).resolves.toEqual({ items: [{ name: "DA-PCR-1" }], total: 4 });

    const query = new URL(call(0).url, "http://x").searchParams;
    expect(Object.fromEntries(query)).toEqual({ limit: "50", start: "0", status: "Pending,Approved", user_id: "da1@iam.internal", mine: "1" });
  });
});

describe("a change request's rows", () => {
  const request = {
    name: "DA-PCR-1",
    status: "Pending",
    changes: [
      { property: "mobile", old: "0921562251", new: "0911000000" },
      { property: "specialisation", old: null, new: "LIVESTOCK" },
    ],
  };

  it("names the properties and shows old and new, with a coded value named when a name is given", () => {
    expect(changedFields(request)).toEqual(["mobile", "specialisation"]);
    expect(changeRows(request, (property, value) => (property === "specialisation" && value === "LIVESTOCK" ? "Livestock" : undefined))).toEqual([
      { field: "mobile", label: "Phone number", from: "0921562251", to: "0911000000" },
      { field: "specialisation", label: "Specialisation", from: "—", to: "Livestock" },
    ]);
  });

  it("names a list property by its list and writes a record as its fields", () => {
    expect(profileFieldLabel("family:new")).toBe("Family member");
    expect(profileFieldLabel("certificates:q-1")).toBe("Certificate");
    const added = { name: "DA-PCR-2", status: "Pending", changes: [{ property: "family:new", old: null, new: { name: "Sara", relationship: "SPOUSE", date_of_birth: null } }] };
    expect(changeRows(added)).toEqual([{ field: "family:new", label: "Family member", from: "—", to: "name: Sara, relationship: SPOUSE" }]);
  });

  it("has no rows for a request without a changes list", () => {
    expect(changeRows({ name: "X", status: "Pending" })).toEqual([]);
    expect(changeRows({ name: "X", status: "Pending", changes: { mobile: { from: "a", to: "b" } } as never })).toEqual([]);
  });

  it("reads Pending, and the Pending states of older requests, as waiting", () => {
    expect(["Pending", "Pending Supervisor", "Approved", "Rejected", null].map(isPendingChange)).toEqual([true, true, false, false, false]);
  });
});

describe("farmer updates and links", () => {
  it("PATCHes the farmer with the edits and client_op_id", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { data: { event_id: "E-1", status: "queued", updates: { household_size: 6 } } }));

    await updateFarmer("FRM-1", { household_size: 6 }, "op-2");

    expect(call(0)).toEqual({ url: "/v1/da-services/farmers/FRM-1", method: "PATCH" });
    expect(sentBody(0)).toEqual({ household_size: 6, client_op_id: "op-2" });
  });

  it("reads the queued updates of a farmer", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { data: { pending_updates: [{ event_id: "E-1", status: "Pending" }], total_pending: 1 } }));

    await expect(fetchFarmerUpdateStatus("FRM-1")).resolves.toEqual({ pending: [{ event_id: "E-1", status: "Pending" }], total: 1 });
  });

  it("retries a failed update", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { data: {} }));

    await retryFarmerUpdate("E-1");

    expect(call(0)).toEqual({ url: "/v1/da-services/farmers/updates/E-1/retry", method: "POST" });
  });

  it("lists farmer links", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { data: [] }));

    await listFarmerLinks({ daId: "DA-000001", active: true });

    const query = new URL(call(0).url, "http://x").searchParams;
    expect(Object.fromEntries(query)).toEqual({ da_id: "DA-000001", is_active: "1" });
  });
});

describe("retryGrievanceSync", () => {
  it("retries one named event or all when none is given", async () => {
    fetchMock.mockImplementation(async () => json(200, { data: { retried: [], count: 0 } }));

    await retryGrievanceSync("grievance.submit");
    await retryGrievanceSync();

    expect(call(0).url).toBe("/v1/da-services/grievances/sync/retry");
    expect(sentBody(0)).toEqual({ event_name: "grievance.submit" });
    expect(sentBody(1)).toEqual({});
  });
});
