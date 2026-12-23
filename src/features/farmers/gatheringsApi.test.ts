import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "@/store/useAuthStore";
import { completeGathering, listGatherings } from "./gatheringsApi";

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

describe("listGatherings", () => {
  it("sends from and to together with da_id", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ data: [{ name: "G-1", scheduled_date: "2026-11-24", scheduled_time: "09:00:00" }], meta: { total: 1 } })));
    const rows = await listGatherings({ from: "2026-11-23", to: "2026-11-29", da_id: "DA-1" });
    // The backend sends the date and the time apart; the planner reads them as one scheduled_at.
    expect(rows).toEqual([{ name: "G-1", scheduled_date: "2026-11-24", scheduled_time: "09:00:00", scheduled_at: "2026-11-24T09:00:00" }]);
    const url = new URL(String(fetchMock.mock.calls[0][0]), "http://x");
    expect(url.pathname).toMatch(/\/da-services\/gatherings$/);
    expect(Object.fromEntries(url.searchParams)).toEqual({ from: "2026-11-23", to: "2026-11-29", da_id: "DA-1" });
  });

  it("drops a lone from (the backend ignores it) and reads a null list as empty", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ data: null })));
    expect(await listGatherings({ from: "2026-11-23" })).toEqual([]);
    expect(new URL(String(fetchMock.mock.calls[0][0]), "http://x").search).toBe("");
  });
});

describe("completeGathering", () => {
  it("POSTs to /gatherings/{id}/complete with no body", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ data: { name: "G 1", status: "Completed" } })));
    expect(await completeGathering("G 1")).toMatchObject({ status: "Completed" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/\/da-services\/gatherings\/G%201\/complete$/);
    expect(init?.method).toBe("POST");
    expect(init?.body).toBeUndefined();
  });
});
