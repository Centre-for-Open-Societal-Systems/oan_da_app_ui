import { beforeEach, describe, expect, it, vi } from "vitest";
import { preloadAreaTree, resetAreaNames } from "@/features/geo";
import { resetMasterData } from "@/features/masterData";
import { useAuthStore } from "@/store/useAuthStore";
import { kebeleName, loadKebeleNames } from "./kebeleNames";

const fetchMock = vi.fn<typeof fetch>();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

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

const DA = {
  region: { id: "ET01", name: "Tigray" },
  zone: { id: "ET0107", name: "Mekele" },
  woreda: { id: "ET010701", name: "Quiha" },
  kebele: { id: "10607101003", name: "Asmelash" },
};

beforeEach(() => {
  globalThis.sessionStorage = new MemoryStorage();
  globalThis.localStorage = new MemoryStorage();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url) =>
    String(url).includes("field_name=kebele&parent=ET010701") ? json({ data: [{ code: "10607101003", name: "Asmelash", parent: "ET010701" }] }) : json({ data: [] }),
  );
  resetAreaNames();
  resetMasterData();
  vi.stubGlobal("fetch", fetchMock);
  useAuthStore.getState().signIn({ id: "u", name: "u", email: "u" }, "DA", { accessToken: "t", refreshToken: "r", expiresAt: Date.now() + 600_000 });
});

describe("kebeleName", () => {
  it("names the DA's Kebeles from their area tree, Data Not Found for one outside it", async () => {
    void preloadAreaTree(DA);
    await loadKebeleNames(["10607101003", "10607101099", null]);
    expect(kebeleName("10607101003")).toBe("Asmelash");
    expect(kebeleName("10607101099")).toBe("Data Not Found");
  });

  it("keeps a name as given, null as null, and never throws", async () => {
    await expect(loadKebeleNames(["Bako Tibe"])).resolves.toBeUndefined();
    expect(kebeleName("Bako Tibe")).toBe("Bako Tibe");
    expect(kebeleName(null)).toBeNull();
  });
});
