import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "@/store/useAuthStore";
import { fetchFarmerUpdateStatus, listFarmerLinks, retryFarmerUpdate, updateFarmer } from "@/features/farmers";
import { retryGrievanceSync } from "@/features/grievances";
import { changedFields, changeRows, describeChangeRequestError, describeProfileError, fetchAgentProfile, fetchMyProfile, fetchProfileDocument, isPendingChange, listChangeRequests, profileFieldLabel, fetchRegistryDocument, requestAction, requestSection, submitChangeRequest, submitChangeRequestGroups, uploadFileName, uploadProfileDocument, type ChangeRequest, type ChangeRequestGroup } from "./api";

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
    expect(other.profile.qualifications?.[0].certificates).toMatchObject([{ document_id: "d1", name: "Diploma" }]);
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

  it("submits several sections as one request: `changes` is the list of groups", async () => {
    fetchMock.mockResolvedValueOnce(json(201, { data: { name: "DA-PCR-3", status: "Pending" } }));

    const groups: ChangeRequestGroup[] = [
      { section: "Contact", action: "update", changes: [{ property: "telegram", old: null, new: "+251911000111" }] },
      { section: "Photo", action: "set", changes: [{ property: "photo", old: null, new: { document_id: "doc-7", name: "me.png" } }] },
    ];
    await submitChangeRequestGroups({ userId: "da1@iam.internal", groups, reason: "Updated from My profile", clientOpId: "op-3" });

    expect(call(0)).toEqual({ url: "/v1/da-services/profile/change-requests", method: "POST" });
    expect(sentBody(0)).toEqual({ user_id: "da1@iam.internal", changes: groups, reason: "Updated from My profile", client_op_id: "op-3" });
  });

  it("sends one section as the one-section body, which every backend takes", async () => {
    fetchMock.mockResolvedValueOnce(json(201, { data: { name: "DA-PCR-4", status: "Pending" } }));
    const changes = [{ property: "telegram", old: null, new: "+251911000111" }];

    await submitChangeRequestGroups({ userId: "da1@iam.internal", groups: [{ section: "Contact", action: "update", changes }], clientOpId: "op-4" });

    expect(sentBody(0)).toEqual({ user_id: "da1@iam.internal", section: "Contact", action: "update", changes, client_op_id: "op-4" });
  });

  it("sends one request per section to a backend that does not know the grouped body", async () => {
    fetchMock
      .mockResolvedValueOnce(json(400, { status: "error", code: "VALIDATION_ERROR", message: "Unknown section: . Use one of Contact, Qualifications, Identity, Education records, Certificates, Family members, Photo." }))
      .mockResolvedValueOnce(json(201, { data: { name: "DA-PCR-5", status: "Pending" } }))
      .mockResolvedValueOnce(json(201, { data: { name: "DA-PCR-6", status: "Pending" } }));
    const groups: ChangeRequestGroup[] = [
      { section: "Contact", action: "update", changes: [{ property: "telegram", old: null, new: "+251911000111" }] },
      { section: "Photo", action: "set", changes: [{ property: "photo", old: null, new: { document_id: "doc-7", name: "me.png" } }] },
    ];

    const made = await submitChangeRequestGroups({ userId: "da1@iam.internal", groups, clientOpId: "op-5" });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(sentBody(1)).toEqual({ user_id: "da1@iam.internal", ...groups[0], client_op_id: "op-5:0" });
    expect(sentBody(2)).toEqual({ user_id: "da1@iam.internal", ...groups[1], client_op_id: "op-5:1" });
    expect(made.name).toBe("DA-PCR-6");
  });

  it("does not fall back on any other refusal of a grouped request", async () => {
    fetchMock.mockResolvedValueOnce(json(400, { status: "error", code: "VALIDATION_ERROR", message: "Unknown section: Location. Use one of Contact." }));
    const groups: ChangeRequestGroup[] = [
      { section: "Contact", action: "update", changes: [{ property: "telegram", old: null, new: "+251911000111" }] },
      { section: "Photo", action: "delete", changes: [{ property: "photo", old: "doc-1", new: null }] },
    ];

    await expect(submitChangeRequestGroups({ userId: "da1@iam.internal", groups, clientOpId: "op-6" })).rejects.toThrow("Unknown section: Location");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("asks the document store for a document's link by its id", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { data: { document_id: "doc-7", url: "https://files.example/doc-7", registry: "da" } }));

    await expect(fetchRegistryDocument("doc-7")).resolves.toMatchObject({ url: "https://files.example/doc-7" });
    expect(call(0)).toEqual({ url: "/v1/da-services/documents/doc-7?registry=da", method: "GET" });
  });

  it("leaves an empty reason out", async () => {
    fetchMock.mockResolvedValueOnce(json(201, { data: { name: "DA-PCR-2" } }));

    await submitChangeRequest({ userId: "u", section: "Identity", action: "update", changes: [{ property: "marital_status", old: null, new: "MARRIED" }], clientOpId: "op-2" });

    expect(sentBody(0)).not.toHaveProperty("reason");
  });

  it("uploads a photo as multipart `file` and answers its document_id for the Photo request", async () => {
    fetchMock.mockResolvedValueOnce(json(201, { data: { document_id: "doc-7", file_name: "me.png", url: null } }));

    const file = new File([new Uint8Array([1, 2, 3])], "me.png", { type: "image/png" });
    await expect(uploadProfileDocument(file)).resolves.toMatchObject({ document_id: "doc-7", file_name: "me.png" });

    expect(call(0)).toEqual({ url: "/v1/da-services/profile/uploads", method: "POST" });
    const body = fetchMock.mock.calls[0][1]!.body as FormData;
    expect(body).toBeInstanceOf(FormData);
    expect((body.get("file") as File).name).toBe("me.png");
  });

  it("uploads a file whose name has several dots under a name with one extension", async () => {
    fetchMock.mockResolvedValueOnce(json(201, { data: { document_id: "doc-8", file_name: "x.jpeg" } }));

    await uploadProfileDocument(new File([new Uint8Array([1])], "WhatsApp Image 2026-12-11 at 5.30.12 PM.jpeg", { type: "image/jpeg" }));

    expect(((fetchMock.mock.calls[0][1]!.body as FormData).get("file") as File).name).toBe("WhatsApp Image 2026-12-11 at 5_30_12 PM.jpeg");
    expect(uploadFileName("diploma.pdf")).toBe("diploma.pdf");
    expect(uploadFileName("scan.final.v2.PNG")).toBe("scan_final_v2.PNG");
    expect(uploadFileName("noextension")).toBe("noextension");
  });

  it("shows the backend's reason when a request is not allowed, not the profile's own 403 text", async () => {
    fetchMock.mockImplementation(async () => json(403, { status: "error", code: "PERMISSION_DENIED", message: "You are not a Supervisor of this DA's Woreda." }));
    const refused = await submitChangeRequest({ userId: "da@x", section: "Contact", action: "update", changes: [{ property: "mobile", old: null, new: "0911000000" }], clientOpId: "op" }).catch((e: unknown) => e);

    expect(describeChangeRequestError(refused)).toBe("You are not a Supervisor of this DA's Woreda.");
    expect(describeProfileError(refused)).toBe("Your account is not bound to a DA-ID, so there is no registry profile to show.");
  });

  it("says which request is still open when the backend refuses a second one for the same property", async () => {
    const refusal = (message: string) => json(400, { status: "error", code: "OPEN_REQUEST_EXISTS", message });
    fetchMock.mockResolvedValueOnce(refusal("User 6449e68cfb7ffebca1a9dfcce37fa681@iam.internal already has an open change request for photo (DA-PCR-2026-0000094: Waiting for a decision). It must be finished first."));
    fetchMock.mockResolvedValueOnce(refusal("User u@iam.internal already has an open change request for family:new (DA-PCR-2026-0000101: Waiting for a decision). It must be finished first."));
    const send = () => submitChangeRequest({ userId: "u", section: "Photo", action: "delete", changes: [{ property: "photo", old: null, new: null }], clientOpId: "op" }).catch((e: unknown) => e);

    expect(describeProfileError(await send())).toBe("A request for the profile photo (DA-PCR-2026-0000094) is already waiting for a decision. It must be approved or rejected before another can be sent.");
    expect(describeProfileError(await send())).toContain("A request for the family member (DA-PCR-2026-0000101)");
  });

  it("says an approved request still blocks a new one until the registry applies it", async () => {
    fetchMock.mockResolvedValueOnce(json(400, { status: "error", code: "OPEN_REQUEST_EXISTS", message: "User u@iam.internal already has an open change request for mobile (DA-PCR-2026-0000089: Approved). It must be finished first." }));
    const refused = await submitChangeRequest({ userId: "u", section: "Contact", action: "update", changes: [{ property: "mobile", old: null, new: "0911000000" }], clientOpId: "op" }).catch((e: unknown) => e);

    expect(describeProfileError(refused)).toBe("The request for the phone number (DA-PCR-2026-0000089) is approved and waits to be applied in the DA Registry. Another one cannot be sent until then.");
  });

  it("lists by status and the DA's user, and reads meta.total", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { data: [{ name: "DA-PCR-1" }], meta: { total: 4 } }));

    await expect(listChangeRequests({ status: ["Pending", "Approved"], userId: "da1@iam.internal" })).resolves.toEqual({ items: [{ name: "DA-PCR-1" }], total: 4 });

    const query = new URL(call(0).url, "http://x").searchParams;
    expect(Object.fromEntries(query)).toEqual({ limit: "50", start: "0", status: "Pending,Approved", user_id: "da1@iam.internal" });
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
    expect(changeRows(added)).toEqual([{ field: "family:new", label: "Family member", from: "—", to: "Sara · SPOUSE" }]);
  });

  it("reads changes grouped by section (backend PR #193), as one flat list", () => {
    // A row of GET /profile/change-requests since the backend takes several sections in one request.
    const grouped = {
      name: "DA-PCR-2026-0000290",
      status: "Pending",
      changes: [
        { section: "Contact", action: "update", changes: [{ property: "email", old: "a@x.et", new: "b@x.et" }] },
        { section: "Photo", action: "set", changes: [{ property: "photo", old: null, new: { document_id: "d-1", name: "me.png" } }] },
      ],
    } as unknown as ChangeRequest;
    expect(changedFields(grouped)).toEqual(["email", "photo"]);
    expect(changeRows(grouped).map((c) => [c.label, c.from, c.to])).toEqual([
      ["Email", "a@x.et", "b@x.et"],
      ["Profile photo", "—", "me.png"],
    ]);
    expect(requestSection(grouped)).toBe("Contact, Photo");
    expect(requestAction(grouped)).toBe("update");
    // The older flat row keeps its own section and action.
    const flat: ChangeRequest = { name: "X", status: "Pending", section: "Contact", action: "update", changes: [{ property: "mobile", old: null, new: "0911000000" }] };
    expect(requestSection(flat)).toBe("Contact");
    expect(requestAction(flat)).toBe("update");
    expect(requestSection({ name: "X", status: "Pending" })).toBeNull();
  });

  it("writes a list row as its details, without the ids it is found by", () => {
    const row = (property: string, old: unknown, next: unknown) => changeRows({ name: "X", status: "Pending", changes: [{ property, old, new: next }] })[0];
    const NAMES: Record<string, string> = { SPOUSE: "Spouse", DIPLOMA: "Diploma" };
    const names = (property: string, value: unknown) => (property === "relationship" || property === "education_level" ? NAMES[String(value)] : undefined);

    expect(row("certificates:q-1", null, { record_id: "q-1", document_id: "506f5cf1", name: "scan.png", title: "Diploma in Plant Science", issued_on: "2020-01-01" })).toMatchObject({ from: "—", to: "Diploma in Plant Science · scan.png · issued 2020" });
    expect(row("certificates:q-1", { record_id: "q-1", document_id: "506f5cf1", name: "scan.png" }, null)).toMatchObject({ from: "scan.png", to: "—" });
    expect(row("photo", { name: "Current photo" }, { document_id: "4af4fbc2", name: "me.png" })).toMatchObject({ from: "Current photo", to: "me.png" });
    expect(changeRows({ name: "X", status: "Pending", changes: [{ property: "family", old: null, new: { record_id: "m-1", name: "Sara", relationship: "SPOUSE", date_of_birth: "1990-03-12" } }] }, names)[0].to).toBe("Sara · Spouse · born 12 Mar 1990");
    expect(changeRows({ name: "X", status: "Pending", changes: [{ property: "record:new", old: null, new: { education_level: "DIPLOMA", passout_year: 2018 } }] }, names)[0].to).toBe("Diploma · passed 2018");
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
