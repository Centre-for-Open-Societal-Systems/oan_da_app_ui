import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "@/store/useAuthStore";
import { fetchAuthFile } from "./download";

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

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  globalThis.sessionStorage = new MemoryStorage();
  globalThis.localStorage = new MemoryStorage();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  useAuthStore.getState().signIn({ id: "u", name: "u", email: "u" }, "Supervisor", { accessToken: "t", refreshToken: "r", expiresAt: Date.now() + 600_000 });
});

describe("fetchAuthFile", () => {
  it("returns the file and its name from Content-Disposition", async () => {
    fetchMock.mockResolvedValueOnce(new Response("bytes", { headers: { "Content-Type": XLSX, "Content-Disposition": 'attachment; filename="attendance.xlsx"' } }));
    await expect(fetchAuthFile("/da-services/x", "fallback.xlsx", XLSX)).resolves.toMatchObject({ name: "attendance.xlsx" });
  });

  it("refuses a JSON answer to a file request instead of saving it as the file", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ data: [] }), { headers: { "Content-Type": "application/json" } }));
    await expect(fetchAuthFile("/da-services/x", "fallback.xlsx", XLSX)).rejects.toMatchObject({ status: 415 });
  });
});
