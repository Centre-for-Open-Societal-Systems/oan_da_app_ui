import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "@/store/useAuthStore";
import { broadcastToKebele, broadcastToWoreda, listNotifications, listSentBroadcasts, markAllNotificationsRead, markNotificationRead, notificationRoute } from "./api";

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
    fetchMock.mockResolvedValueOnce(json(200, { data: { broadcast_id: "B-1", duplicate: false, recipients: 3, scope: "woreda", scope_value: "ET120205" } }));

    const result = await broadcastToWoreda({ title: "Title", body: "Message", woredaCode: "ET120205", clientOpId: "op-1" });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/v1/da-services/notifications/broadcast");
    expect(JSON.parse(String(init?.body))).toMatchObject({ scope: "woreda", scope_value: "ET120205", client_op_id: "op-1" });
    expect(result).toEqual({ broadcastId: "B-1", duplicate: false, recipients: 3, scopeValue: "ET120205" });
  });

  it("broadcasts to a Kebele by its code", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { data: { broadcast_id: "B-2", duplicate: false, recipients: 2, scope: "kebele", scope_value: "ET04-W01-K03" } }));

    const result = await broadcastToKebele({ title: "Title", body: "Message", kebeleCode: "ET04-W01-K03", clientOpId: "op-2" });

    const [, init] = fetchMock.mock.calls[0];
    expect(JSON.parse(String(init?.body))).toMatchObject({ scope: "kebele", scope_value: "ET04-W01-K03", client_op_id: "op-2" });
    expect(result).toEqual({ broadcastId: "B-2", duplicate: false, recipients: 2, scopeValue: "ET04-W01-K03" });
  });

  it("sends the recipient group and the channels picked on the form, and leaves them out when not given", async () => {
    const sent = { data: { broadcast_id: "B-3", duplicate: false, recipients: 1, scope: "woreda", scope_value: "ET120205" } };
    fetchMock.mockResolvedValueOnce(json(200, sent)).mockResolvedValueOnce(json(200, sent));

    await broadcastToWoreda({ title: "Title", woredaCode: "ET120205", recipientGroup: "Development Agents", channels: ["in_app"] });
    await broadcastToWoreda({ title: "Title", woredaCode: "ET120205" });

    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({ recipient_group: "Development Agents", channels: ["in_app"] });
    const bare = JSON.parse(String(fetchMock.mock.calls[1][1]?.body));
    expect("recipient_group" in bare || "channels" in bare).toBe(false);
  });
});

describe("sent broadcasts", () => {
  it("reads the broadcasts the user sent, with the area and the recipient count", async () => {
    const row = { id: "DA-BCT-2026-0000001", kind: "Broadcast", title: "Vouchers", body: "Collect them.", href: "/notifications", source: "Informational", scope: "woreda", scope_value: "ET041006", region: "ET04", zone: "ET0410", woreda: "ET041006", kebele: null, recipient_group: "Development Agents", channels: ["in_app"], recipients: 12, at: "2026-12-15T09:00:00" };
    fetchMock.mockResolvedValueOnce(json(200, { data: [row], meta: { total: 1, limit: 100, start: 0 } }));
    const out = await listSentBroadcasts();
    expect(String(fetchMock.mock.calls[0][0])).toContain("/da-services/notifications?sent=1&limit=100&start=0");
    expect(out).toEqual({
      supported: true,
      total: 1,
      items: [{ id: "DA-BCT-2026-0000001", title: "Vouchers", body: "Collect them.", source: "Informational", scope: "woreda", scopeValue: "ET041006", area: { region: "ET04", zone: "ET0410", woreda: "ET041006", kebele: null }, recipientGroup: "Development Agents", channels: ["in_app"], recipients: 12, at: "2026-12-15T09:00:00" }],
    });
  });

  it("does not show notifications as sent broadcasts when the backend has no sent list yet", async () => {
    // An older backend ignores `sent` and answers with the user's own notifications.
    const received = { id: "N-1", kind: "Broadcast", title: "To me", body: null, href: "/notifications", read: false, at: "2026-12-15T09:00:00" };
    fetchMock.mockResolvedValueOnce(json(200, { data: [received], meta: { unread_count: 1, limit: 100, start: 0 } }));
    expect(await listSentBroadcasts()).toEqual({ items: [], total: 0, supported: false });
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
