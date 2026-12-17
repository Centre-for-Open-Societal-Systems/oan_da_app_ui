import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "@/store/useAuthStore";
import { KB_LANGUAGES, sendKbArticleToFarmers } from "./knowledgeApi";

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
  useAuthStore.getState().signIn({ id: "u", name: "u", email: "u" }, "Admin", { accessToken: "t", refreshToken: "r", expiresAt: Date.now() + 600_000 });
});

describe("sendKbArticleToFarmers", () => {
  it("posts the form to the article's send-to-farmers route and answers the send request", async () => {
    fetchMock.mockResolvedValueOnce(json(201, { data: { send_request_id: "KB-SR-1", delivery_status: "Queued" } }));

    const result = await sendKbArticleToFarmers("KB-ART-00001", {
      message: "  Daily update on weather ",
      language: KB_LANGUAGES.en,
      channels: ["sms", "telegram"],
      region: "ET01",
      zone: "ET0101",
      woreda: "ET010108",
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/v1/da-services/knowledge-base/articles/KB-ART-00001/send-to-farmers");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({
      message: "Daily update on weather",
      language: "EN",
      channels: ["sms", "telegram"],
      region: "ET01",
      zone: "ET0101",
      woreda: "ET010108",
    });
    expect(result).toEqual({ sendRequestId: "KB-SR-1", deliveryStatus: "Queued" });
  });

  it("leaves out the area levels not picked", async () => {
    fetchMock.mockResolvedValueOnce(json(201, { data: { send_request_id: "KB-SR-2", delivery_status: "Queued" } }));
    await sendKbArticleToFarmers("KB-ART-00001", { message: "Rain soon", language: "EN", channels: ["sms"], woreda: "ET010108" });
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({ message: "Rain soon", language: "EN", channels: ["sms"], woreda: "ET010108" });
  });
});
