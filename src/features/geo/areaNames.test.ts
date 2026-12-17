import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetMasterData } from "@/features/masterData";
import { useAuthStore } from "@/store/useAuthStore";
import { AREA_NOT_FOUND, areaName, isGeoCode, loadAreaNames, resetAreaNames } from "./areaNames";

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

beforeEach(() => {
  globalThis.sessionStorage = new MemoryStorage();
  globalThis.localStorage = new MemoryStorage();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  resetAreaNames();
  resetMasterData();
  useAuthStore.getState().signIn({ id: "u", name: "u", email: "u" }, "Admin", { accessToken: "t", refreshToken: "r", expiresAt: Date.now() + 600_000 });
});

describe("areaName", () => {
  it("names a code from its parent's list, and reads Data Not Found for a code the list does not hold", async () => {
    fetchMock.mockResolvedValueOnce(json({ data: [{ code: "ET01010801", name: "Suhul", parent: "ET010108" }] }));
    await loadAreaNames(["ET01010801", "ET01010805"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toContain("field_name=kebele&parent=ET010108");
    expect(areaName("ET01010801")).toBe("Suhul");
    expect(areaName("ET01010805")).toBe(AREA_NOT_FOUND);
    // The list is read once: a later code under it is answered from it.
    await loadAreaNames(["ET01010809"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(areaName("ET01010809")).toBe(AREA_NOT_FOUND);
  });

  it("reads a code sent with its level in front", async () => {
    fetchMock.mockResolvedValueOnce(json({ data: [{ code: "ET140108101008", name: "Gedo 08", parent: "ET140108" }] }));
    await loadAreaNames(["kebele-ET140108101008"]);
    expect(areaName("kebele-ET140108101008")).toBe("Gedo 08");
    expect(isGeoCode("kebele-ET140108101008")).toBe(true);
  });

  it("keeps the code while its list cannot be read, and leaves names and empty values alone", async () => {
    fetchMock.mockResolvedValueOnce(json({ message: "down" }, 500));
    await loadAreaNames(["ET0401"]);
    expect(areaName("ET0401")).toBe("ET0401");
    expect(areaName("Bako Tibe")).toBe("Bako Tibe");
    expect(isGeoCode("Bako Tibe")).toBe(false);
    expect(areaName(null)).toBe("");
  });
});
