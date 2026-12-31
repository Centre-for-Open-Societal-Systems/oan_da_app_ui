import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "@/store/useAuthStore";
import { broadcastApprovalLabel, broadcastEvent, broadcastToKebele, broadcastToWoreda, fetchBroadcastDocument, listBroadcastRecords, listNotifications, markAllNotificationsRead, markNotificationRead, notificationRoute, sendApprovedBroadcast } from "./api";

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

beforeEach(() => {
  globalThis.sessionStorage = new MemoryStorage();
  globalThis.localStorage = new MemoryStorage();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  useAuthStore.getState().signIn({ id: "u", name: "u", email: "u" }, "DA", { accessToken: "t", refreshToken: "r", expiresAt: Date.now() + 600_000 });
});

describe("notifications api", () => {
  it("lists unread notifications with paging and returns the badge count", async () => {
    const row = { id: "N-1", kind: "Task", title: "t", body: null, href: "/tasks/T-1", read: false, at: "2026-10-15T09:00:00" };
    fetchMock.mockResolvedValueOnce(json(200, { data: [row], meta: { unread_count: 7, limit: 20, start: 20 } }));

    await expect(listNotifications({ unread: true, start: 20 })).resolves.toEqual({ items: [row], unreadCount: 7 });
    expect(fetchMock.mock.calls[0][0]).toBe("/v1/da-services/notifications?limit=20&start=20&unread=1");
  });

  it("leaves out unread for the full list", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { data: [], meta: { unread_count: 0, limit: 20, start: 0 } }));

    await listNotifications();

    expect(fetchMock.mock.calls[0][0]).toBe("/v1/da-services/notifications?limit=20&start=0");
  });

  it("marks one or all read with POST", async () => {
    fetchMock.mockResolvedValue(json(200, { data: {} }));

    await markNotificationRead("DA-NOTIF-0001");
    await markAllNotificationsRead();

    expect(fetchMock.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
      ["/v1/da-services/notifications/DA-NOTIF-0001/read", "POST"],
      ["/v1/da-services/notifications/read-all", "POST"],
    ]);
  });

  it("broadcasts to a Woreda by its code", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { data: { broadcast_id: "B-1", recipients: 3, woreda: "ET120205" } }));

    const result = await broadcastToWoreda({ title: "Title", body: "Message", woredaCode: "ET120205" });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/v1/da-services/notifications/broadcast");
    expect(JSON.parse(String(init?.body))).toMatchObject({ woreda: "ET120205" });
    expect(result).toEqual({ broadcastId: "B-1", recipients: 3, evidence: [], approvalStatus: null });
  });

  it("broadcasts to a Kebele by its code", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { data: { broadcast_id: "B-2", recipients: 2, kebele: "ET04-W01-K03" } }));

    const result = await broadcastToKebele({ title: "Title", body: "Message", kebeleCode: "ET04-W01-K03" });

    const [, init] = fetchMock.mock.calls[0];
    expect(JSON.parse(String(init?.body))).toMatchObject({ kebele: "ET04-W01-K03" });
    expect(result).toEqual({ broadcastId: "B-2", recipients: 2, evidence: [], approvalStatus: null });
  });

  it("sends the recipient group and the channels picked on the form, and leaves them out when not given", async () => {
    const sent = { data: { broadcast_id: "B-3", recipients: 1, woreda: "ET120205" } };
    fetchMock.mockResolvedValueOnce(json(200, sent)).mockResolvedValueOnce(json(200, sent));

    await broadcastToWoreda({ title: "Title", woredaCode: "ET120205", recipientGroup: "Development Agents", channels: ["in_app"] });
    await broadcastToWoreda({ title: "Title", woredaCode: "ET120205" });

    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({ recipient_group: "Development Agents", channels: ["in_app"] });
    const bare = JSON.parse(String(fetchMock.mock.calls[1][1]?.body));
    expect("recipient_group" in bare || "channels" in bare).toBe(false);
    // The backend refuses the former scope / scope_value.
    expect("scope" in bare || "scope_value" in bare).toBe(false);
  });

  it("sends files as multipart, with the fields as form fields and the channels as a JSON list", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { data: { broadcast_id: "B-4", recipients: 2, evidence: [{ document_id: "att-1", file_name: "plot.png" }] } }));
    const files = [new File(["a"], "plot.png", { type: "image/png" }), new File(["b"], "notice.pdf", { type: "application/pdf" })];

    const result = await broadcastToWoreda({ title: "Title", body: "Message", woredaCode: "ET120205", recipientGroup: "Development Agents", channels: ["in_app", "sms"], files });

    const form = fetchMock.mock.calls[0][1]?.body as FormData;
    expect(form).toBeInstanceOf(FormData);
    expect(form.get("title")).toBe("Title");
    expect(form.get("woreda")).toBe("ET120205");
    expect(form.get("recipient_group")).toBe("Development Agents");
    expect(form.get("channels")).toBe('["in_app","sms"]');
    expect(form.has("source")).toBe(false);
    expect(form.getAll("files").map((f) => (f as File).name)).toEqual(["plot.png", "notice.pdf"]);
    expect(result.evidence).toEqual([{ documentId: "att-1", fileName: "plot.png" }]);
  });

  it("asks for a broadcast file's link from the da-services document store", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { data: { document_id: "att 1", url: "https://files/att-1", registry: "da-services" } }));
    expect((await fetchBroadcastDocument("att 1")).url).toBe("https://files/att-1");
    expect(String(fetchMock.mock.calls[0][0])).toBe("/v1/da-services/documents/att%201?registry=da-services");
  });
});

describe("broadcast records", () => {
  it("reads the broadcasts of the user's area, with who sent them and the recipient count", async () => {
    const row = { id: "DA-BCT-2026-0000001", broadcast_id: "DA-BCT-2026-0000001", title: "Vouchers", body: "Collect them.", href: "/notifications", source: "Informational", region: "ET04", zone: "ET0410", woreda: "ET041006", kebele: null, recipient_group: "Development Agents", channels: ["in_app"], recipients: 12, delivery_status: "Queued", sent_by_me: true, at: "2026-12-15T09:00:00", evidence: [{ document_id: "att-1", file_name: "plot.png" }] };
    fetchMock.mockResolvedValueOnce(json(200, { data: [row], meta: { total: 1, limit: 100, start: 0 } }));
    const out = await listBroadcastRecords();
    expect(String(fetchMock.mock.calls[0][0])).toContain("/da-services/broadcasts?limit=100&start=0");
    expect(out).toEqual({
      total: 1,
      items: [{ id: "DA-BCT-2026-0000001", broadcastId: "DA-BCT-2026-0000001", title: "Vouchers", body: "Collect them.", source: "Informational", scope: "woreda", scopeValue: "ET041006", area: { region: "ET04", zone: "ET0410", woreda: "ET041006", kebele: null }, recipientGroup: "Development Agents", channels: ["in_app"], recipients: 12, deliveryStatus: "Queued", approvalStatus: null, canSend: false, sentByMe: true, at: "2026-12-15T09:00:00", evidence: [{ documentId: "att-1", fileName: "plot.png" }] }],
    });
    expect(broadcastEvent(out.items[0])).toBe("broadcast:DA-BCT-2026-0000001");
  });

  it("reads the approval state and whether the user may send it", async () => {
    const row = { id: "B-2", broadcast_id: "B-2", title: "T", body: null, source: null, region: null, zone: null, woreda: null, kebele: "ET01010803", recipient_group: "Development Agents", channels: ["in_app"], recipients: 1, delivery_status: null, approval_status: "Approved", can_send: true, sent_by_me: true, at: "2026-12-21T09:00:00" };
    fetchMock.mockResolvedValueOnce(json(200, { data: [row, { ...row, id: "B-3", approval_status: "Pending", can_send: false }], meta: { total: 2 } }));
    const { items } = await listBroadcastRecords();
    expect(items.map((b) => [b.approvalStatus, b.canSend, b.deliveryStatus])).toEqual([["Approved", true, null], ["Pending", false, null]]);
  });
});

describe("broadcast approval", () => {
  it("says a DA's new broadcast is pending", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { message: "Broadcast submitted for approval.", data: { broadcast_id: "B-9", recipients: 1, approval_status: "Pending", delivery_status: null, can_send: false, evidence: [] } }));
    expect((await broadcastToKebele({ title: "Title", body: "Message", kebeleCode: "ET01010803" })).approvalStatus).toBe("Pending");
  });

  it("sends an approved broadcast with a POST to its send link", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { data: { broadcast_id: "DA-BCT 1", recipients: 4, approval_status: "Approved", delivery_status: "Queued", can_send: false, evidence: [] } }));
    const sent = await sendApprovedBroadcast("DA-BCT 1");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/v1/da-services/notifications/broadcast/DA-BCT%201/send");
    expect(init?.method).toBe("POST");
    expect(sent).toEqual({ broadcastId: "DA-BCT 1", recipients: 4, approvalStatus: "Approved", deliveryStatus: "Queued", canSend: false });
  });

  it("labels a broadcast that has not gone out, and nothing once it is sent", () => {
    expect(broadcastApprovalLabel({ approvalStatus: "Pending", deliveryStatus: null, canSend: false })).toBe("Pending approval");
    expect(broadcastApprovalLabel({ approvalStatus: "Rejected", deliveryStatus: null, canSend: false })).toBe("Rejected");
    expect(broadcastApprovalLabel({ approvalStatus: "Approved", deliveryStatus: null, canSend: true })).toBe("Ready to send");
    // Approved but not this user's to send, already sent, or from before approvals: the list shows what it did before.
    expect(broadcastApprovalLabel({ approvalStatus: "Approved", deliveryStatus: null, canSend: false })).toBeNull();
    expect(broadcastApprovalLabel({ approvalStatus: "Approved", deliveryStatus: "Queued", canSend: false })).toBeNull();
    expect(broadcastApprovalLabel({ approvalStatus: null, deliveryStatus: null, canSend: false })).toBeNull();
  });
});

describe("notificationRoute", () => {
  it("opens a waiting profile change in the Approvals inbox, on its request", () => {
    expect(notificationRoute("/profile/change-requests/DA-PCR-2026-0000105")).toBe("/approvals?request=DA-PCR-2026-0000105");
    expect(notificationRoute("/profile/change-requests")).toBe("/approvals");
    // A follow-up task has no page of its own: it opens Field Visits.
    expect(notificationRoute("/tasks/DA-TASK-0001")).toBe("/visits");
  });

  it("leaves any other link as sent", () => {
    expect(notificationRoute("/profile")).toBe("/profile");
    expect(notificationRoute("/assignments")).toBe("/assignments");
  });
});
