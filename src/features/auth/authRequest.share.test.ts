import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "@/store/useAuthStore";
import { authRequest } from "./session";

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

beforeEach(() => {
  globalThis.sessionStorage = new MemoryStorage();
  globalThis.localStorage = new MemoryStorage();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  useAuthStore.getState().signIn({ id: "u", name: "u", email: "u" }, "DA", { accessToken: "t", refreshToken: "r", expiresAt: Date.now() + 600_000 });
});

describe("authRequest sharing", () => {
  it("sends one call for identical GETs made together", async () => {
    fetchMock.mockImplementation(async () => json({ status: "success", data: [] }));

    await Promise.all([authRequest("/da-services/x?a=1"), authRequest("/da-services/x?a=1"), authRequest("/da-services/x?a=1")]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("keeps different paths apart", async () => {
    fetchMock.mockImplementation(async () => json({ status: "success", data: [] }));

    await Promise.all([authRequest("/da-services/x?a=1"), authRequest("/da-services/x?a=2")]);

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("reads again after a write, so no screen shows data from before the change", async () => {
    fetchMock.mockImplementation(async () => json({ status: "success", data: [] }));

    await authRequest("/da-services/x");
    await authRequest("/da-services/x", { method: "POST", body: {} });
    await authRequest("/da-services/x");

    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("keeps a read POST from clearing the shared GETs", async () => {
    fetchMock.mockImplementation(async () => json({ status: "success", data: [] }));

    await authRequest("/da-services/x");
    await authRequest("/da-services/da-agents", { method: "POST", body: {}, read: true });
    await authRequest("/da-services/x");

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("sends the read flag nowhere: the POST goes out as an ordinary request", async () => {
    fetchMock.mockImplementation(async () => json({ status: "success", data: [] }));

    await authRequest("/da-services/da-agents", { method: "POST", body: { a: 1 }, read: true });

    const sent = fetchMock.mock.calls[0][1] as RequestInit;
    expect(sent.method).toBe("POST");
    expect(JSON.parse(String(sent.body))).toEqual({ a: 1 });
  });

  it("does not keep a failed GET", async () => {
    fetchMock.mockImplementationOnce(async () => json({ message: "down" }, 500));
    fetchMock.mockImplementation(async () => json({ status: "success", data: [] }));

    await expect(authRequest("/da-services/y")).rejects.toThrow();
    await expect(authRequest("/da-services/y")).resolves.toBeDefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
