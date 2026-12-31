import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "@/store/useAuthStore";
import { resetMasterData } from "@/features/masterData";
import { codeList, codeName, codeOptions, codePlaceholder, isCodeListRead, loadCodeList, resetCodeLists } from "./codeLists";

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
const rows = [
  { id: "1", code: "DIPLOMA", name: "Diploma", field_name: "DA_EDUCATION_LEVEL", parent: null, sort_order: 1 },
  { id: "2", code: "DEGREE", name: "Degree", field_name: "DA_EDUCATION_LEVEL", parent: null, sort_order: 2 },
];

beforeEach(() => {
  globalThis.sessionStorage = new MemoryStorage();
  globalThis.localStorage = new MemoryStorage();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  resetCodeLists();
  resetMasterData();
  useAuthStore.getState().signIn({ id: "u", name: "u", email: "u" }, "DA", { accessToken: "t", refreshToken: "r", expiresAt: Date.now() + 600_000 });
});

describe("code lists", () => {
  it("reads the list of an attribute once and keeps it", async () => {
    fetchMock.mockImplementation(async () => json({ status: "success", data: rows }));

    const [first, second] = await Promise.all([loadCodeList("DA_EDUCATION_LEVEL"), loadCodeList("DA_EDUCATION_LEVEL")]);
    await loadCodeList("DA_EDUCATION_LEVEL");

    expect(first).toEqual([{ code: "DIPLOMA", name: "Diploma" }, { code: "DEGREE", name: "Degree" }]);
    expect(second).toBe(first);
    expect(codeList("DA_EDUCATION_LEVEL")).toBe(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("/v1/da-services/get_master_data?data_type=attribute&field_name=DA_EDUCATION_LEVEL");
  });

  it("leaves a list that cannot be read empty and asks again next time", async () => {
    fetchMock.mockImplementationOnce(async () => json({ status: "error", message: "Master Data is unavailable." }, 503));
    fetchMock.mockImplementation(async () => json({ status: "success", data: rows }));

    await expect(loadCodeList("DA_EDUCATION_LEVEL")).resolves.toEqual([]);
    expect(codeList("DA_EDUCATION_LEVEL")).toEqual([]);
    // Unread, not empty: a dropdown shows its Retry instead of an empty list.
    expect(isCodeListRead("DA_EDUCATION_LEVEL")).toBe(false);
    await expect(loadCodeList("DA_EDUCATION_LEVEL")).resolves.toHaveLength(2);
    expect(isCodeListRead("DA_EDUCATION_LEVEL")).toBe(true);
  });

  it("shows the name of a code, and the code itself when the list does not hold it", () => {
    const list = [{ code: "DIPLOMA", name: "Diploma" }];

    expect(codeName(list, "DIPLOMA")).toBe("Diploma");
    expect(codeName(list, "PHD")).toBe("PHD");
    expect(codeName([], "DIPLOMA")).toBe("DIPLOMA");
    expect(codeName(list, null)).toBe("");
  });

  it("keeps the current value in a dropdown when the list does not hold it", () => {
    const list = [{ code: "DIPLOMA", name: "Diploma" }];

    expect(codeOptions(list, "DIPLOMA")).toBe(list);
    expect(codeOptions(list, "PHD")).toEqual([{ code: "PHD", name: "PHD" }, { code: "DIPLOMA", name: "Diploma" }]);
    expect(codeOptions(list, "")).toBe(list);
    expect(codePlaceholder("Education level")).toBe("Select education level");
  });
});
