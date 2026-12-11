import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "@/store/useAuthStore";
import { getMasterData, resetMasterData } from "./api";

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
const zone = { code: "ET1201", name: "Agnewak", parent: "ET12" };

beforeEach(() => {
  globalThis.sessionStorage = new MemoryStorage();
  globalThis.localStorage = new MemoryStorage();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  resetMasterData();
  useAuthStore.getState().signIn({ id: "u", name: "u", email: "u" }, "DA", { accessToken: "t", refreshToken: "r", expiresAt: Date.now() + 600_000 });
});

describe("getMasterData", () => {
  it("reads a list once for the same request, and again for another one", async () => {
    fetchMock.mockImplementation(async () => json({ status: "success", data: [zone] }));

    const [first, second] = await Promise.all([
      getMasterData({ data_type: "geo", field_name: "zone", parent: "ET12" }),
      getMasterData({ data_type: "geo", field_name: "zone", parent: "ET12" }),
    ]);
    await getMasterData({ data_type: "attribute", field_name: "GENDER" });

    expect(first).toEqual([zone]);
    expect(second).toBe(first);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/v1/da-services/get_master_data?data_type=geo&field_name=zone&parent=ET12",
      "/v1/da-services/get_master_data?data_type=attribute&field_name=GENDER",
    ]);
  });

  it("shares one call between a geo list read with paging and one read without it", async () => {
    fetchMock.mockImplementation(async () => json({ status: "success", data: [zone] }));

    const withPaging = await getMasterData({ data_type: "geo", field_name: "zone", parent: "ET12", current_page: 1, page_size: 500 });
    const without = await getMasterData({ data_type: "geo", field_name: "zone", parent: "ET12" });

    expect(without).toBe(withPaging);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("rejects when the list cannot be read, and asks again next time", async () => {
    fetchMock.mockImplementationOnce(async () => json({ status: "error", message: "Master Data is unavailable." }, 503));
    fetchMock.mockImplementation(async () => json({ status: "success", data: [zone] }));

    await expect(getMasterData({ data_type: "geo", field_name: "zone", parent: "ET12" })).rejects.toThrow();
    await expect(getMasterData({ data_type: "geo", field_name: "zone", parent: "ET12" })).resolves.toEqual([zone]);
  });

  it("gives no rows for a response without data", async () => {
    fetchMock.mockImplementation(async () => json({ status: "success" }));

    await expect(getMasterData({ data_type: "attribute", field_name: "GENDER" })).resolves.toEqual([]);
  });
});
