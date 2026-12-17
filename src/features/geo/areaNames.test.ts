import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetMasterData } from "@/features/masterData";
import { useAuthStore } from "@/store/useAuthStore";
import { AREA_NOT_FOUND, areaAncestors, areaName, loadAreaNames, preloadAreaTree, resetAreaNames } from "./areaNames";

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

// The geo Master Data as the live service sends it: codes do not all follow ET + digits (woreda 140101, kebele 10607101003).
const LISTS: Record<string, { code: string; name: string }[]> = {
  "region:ET": [{ code: "ET01", name: "Tigray" }, { code: "ET14", name: "Addis Ababa" }],
  "zone:ET01": [{ code: "ET0107", name: "Mekele" }, { code: "ET0101", name: "Semen Mirab" }],
  "zone:ET14": [{ code: "ET1401", name: "Region 14" }],
  "woreda:ET0107": [{ code: "ET010701", name: "Quiha" }],
  "woreda:ET0101": [{ code: "ET010108", name: "Shire" }],
  "woreda:ET1401": [{ code: "140101", name: "Wereda 01" }],
  "kebele:ET010701": [{ code: "10607101003", name: "Asmelash" }, { code: "10607101001", name: "Shbta" }],
  "kebele:140101": [{ code: "14010101", name: "Kebele 01" }],
};

const listOf = (url: string) => {
  const q = new URL(url, "http://x").searchParams;
  return `${q.get("field_name")}:${q.get("parent")}`;
};
const calls = () => fetchMock.mock.calls.map(([url]) => listOf(String(url)));

const DA = {
  region: { id: "ET01", name: "Tigray" },
  zone: { id: "ET0107", name: "Mekele" },
  woreda: { id: "ET010701", name: "Quiha" },
  kebele: { id: "10607101003", name: "Asmelash" },
};
const ADMIN = { region: null, zone: null, woreda: null, kebele: null };

beforeEach(() => {
  globalThis.sessionStorage = new MemoryStorage();
  globalThis.localStorage = new MemoryStorage();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url) => {
    const rows = LISTS[listOf(String(url))];
    return rows ? json({ data: rows.map((r) => ({ ...r, parent: listOf(String(url)).split(":")[1] })) }) : json({ data: [] });
  });
  vi.stubGlobal("fetch", fetchMock);
  resetAreaNames();
  resetMasterData();
  useAuthStore.getState().signIn({ id: "u", name: "u", email: "u" }, "Admin", { accessToken: "t", refreshToken: "r", expiresAt: Date.now() + 600_000 });
});

describe("preloadAreaTree", () => {
  it("DA: takes region, zone and woreda from /me (no call) and reads that woreda's kebeles: one call", async () => {
    await preloadAreaTree(DA);
    expect(calls()).toEqual(["kebele:ET010701"]);
    // A numeric kebele code is named like any other.
    expect(areaName("10607101003")).toBe("Asmelash");
    expect(areaName("10607101001")).toBe("Shbta");
    expect(areaAncestors("10607101003")).toEqual({ region: "ET01", zone: "ET0107", woreda: "ET010701", kebele: "10607101003" });
    // Outside the tree: Data Not Found, no call.
    expect(areaName("99999999999")).toBe(AREA_NOT_FOUND);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("Supervisor (no kebele in /me): only the kebeles of their woreda are read", async () => {
    await preloadAreaTree({ ...DA, kebele: null });
    expect(calls()).toEqual(["kebele:ET010701"]);
  });

  it("a level /me leaves out is read under the level /me gives above it", async () => {
    await preloadAreaTree({ region: { id: "ET01", name: "Tigray" }, zone: null, woreda: null, kebele: null });
    expect(calls().sort()).toEqual(["woreda:ET0101", "woreda:ET0107", "zone:ET01"]);
    expect(areaAncestors("ET010701")).toEqual({ region: "ET01", zone: "ET0107", woreda: "ET010701" });
  });

  it("shows /me's names at once and a code as given until the tree is read", async () => {
    const run = preloadAreaTree(DA);
    expect(areaName("ET010701")).toBe("Quiha");
    expect(areaName("99999999999")).toBe("99999999999");
    await run;
    expect(areaName("99999999999")).toBe(AREA_NOT_FOUND);
  });

  it("Admin: every region, zone and woreda, no kebele until a screen shows its woreda", async () => {
    await preloadAreaTree(ADMIN);
    expect(calls().sort()).toEqual(["region:ET", "woreda:ET0101", "woreda:ET0107", "woreda:ET1401", "zone:ET01", "zone:ET14"]);
    expect(areaName("140101")).toBe("Wereda 01");
    expect(areaAncestors("140101")).toEqual({ region: "ET14", zone: "ET1401", woreda: "140101" });

    // A kebele with its woreda next to it: that woreda's kebeles are read once.
    await loadAreaNames(["14010101", "140101"]);
    await loadAreaNames(["14010101", "140101"]);
    expect(calls().filter((c) => c.startsWith("kebele:"))).toEqual(["kebele:140101"]);
    expect(areaName("14010101")).toBe("Kebele 01");
  });

  it("reads the tree once: building it again (another screen, the same user) makes no new call", async () => {
    await preloadAreaTree(DA);
    resetAreaNames();
    fetchMock.mockClear();
    await preloadAreaTree(DA);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(areaName("10607101003")).toBe("Asmelash");
  });
});

describe("areaName", () => {
  it("reads a code sent with its level in front, and leaves names and empty values alone", async () => {
    await preloadAreaTree(DA);
    expect(areaName("kebele-10607101003")).toBe("Asmelash");
    expect(areaName("Bako Tibe")).toBe("Bako Tibe");
    expect(areaName(null)).toBe("");
  });

  it("keeps a code as given when a list of the tree could not be read", async () => {
    fetchMock.mockImplementation(async () => json({ message: "down" }, 500));
    await preloadAreaTree(DA);
    expect(areaName("ET010701")).toBe("Quiha");
    expect(areaName("10607101099")).toBe("10607101099");
  });
});
