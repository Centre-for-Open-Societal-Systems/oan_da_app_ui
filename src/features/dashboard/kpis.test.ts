import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "@/store/useAuthStore";
import { fetchKpis, kpiTilesFor } from "./kpis";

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
  useAuthStore.getState().signIn({ id: "u", name: "u", email: "u" }, "Supervisor", { accessToken: "t", refreshToken: "r", expiresAt: Date.now() + 600_000 });
});

describe("kpiTilesFor", () => {
  it("gives a DA four tiles and officers six", () => {
    expect(kpiTilesFor("DA")).toEqual(["visitsCompleted", "followUpsCompleted", "advisoriesCompleted", "raisedGrievances"]);
    for (const role of ["Supervisor", "Executive", "Admin"]) expect(kpiTilesFor(role)).toHaveLength(6);
  });
});

// Completed visits of every type: the backend does not filter by visit_type yet, so the count reads visit_type.
const VISITS = ["Follow-up", "Advisory", "Crop Survey", "Follow-up"].map((visit_type, i) => ({ name: `DA-VIS-${i}`, visit_type, kebele: null }));

describe("fetchKpis", () => {
  it("reads each tile from its own API and leaves the tiles without one empty", async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      // Every visit count reads the rows (meta.total is only the page's size).
      if (url.startsWith("/v1/da-services/visits?")) return json({ data: VISITS, meta: { total: VISITS.length } });
      // The Raised grievances tile reads the list's total for the range, not the undated /grievances/summary.
      if (url.startsWith("/v1/da-services/grievances?")) return json({ data: { items: [], pagination: { total_count: 12 } } });
      // The Agents tile reads the DA Hierarchy (POST /da-agents), as the Agents screen does; not the DA Registry (GET /agents).
      if (url === "/v1/da-services/da-agents") return json({ data: [], meta: { total: 42 } });
      if (url.startsWith("/v1/da-services/agents?")) return json({ data: { agents: [], total: 999 } });
      if (url.startsWith("/v1/da-services/farmers?")) return json({ data: [], meta: { number_of_items: 128 } });
      return json({}, 404);
    });

    const kpis = await fetchKpis(kpiTilesFor("Supervisor"), { from: "2026-10-30", to: "2026-11-28" });

    expect(kpis).toEqual({
      visitsCompleted: { value: 4 },
      followUpsCompleted: { value: 2 },
      advisoriesCompleted: { value: 1 },
      raisedGrievances: { value: 12 },
      agents: { value: 42 },
      farmers: { value: 128 },
    });
    // The three visit tiles share one read of the Completed visits (not one read per tile).
    const visitUrls = fetchMock.mock.calls.map(([u]) => String(u)).filter((u) => u.includes("/visits?"));
    const params = visitUrls.map((u) => new URL(u, "http://x").searchParams.toString());
    expect(params).toEqual(["status=Completed&from=2026-10-30&to=2026-11-28&limit=500&start=0"]);
    // The grievances are asked for the same range (DA-676).
    const grievanceUrl = fetchMock.mock.calls.map(([u]) => String(u)).find((u) => u.includes("/grievances?")) ?? "";
    const asked = new URL(grievanceUrl, "http://x").searchParams;
    expect([asked.get("from_date"), asked.get("to_date"), asked.get("page_size")]).toEqual(["2026-10-30", "2026-11-28", "1"]);
  });

  it("counts the Agents tile in the user's own area, as the Agents screen filters its list", async () => {
    fetchMock.mockImplementation(async () => json({ data: [], meta: { total: 2 } }));
    const area = (id: string) => ({ id, name: id });
    useAuthStore.setState((s) => ({ profile: { ...(s.profile ?? {}), location: { country: null, region: area("ET01"), zone: area("ET0101"), woreda: area("ET010108"), kebele: null } } as typeof s.profile }));

    const kpis = await fetchKpis(["agents"], { from: "2026-11-01", to: "2026-11-28" });

    expect(kpis.agents).toEqual({ value: 2 });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("/v1/da-services/da-agents");
    expect(JSON.parse(String(init!.body))).toMatchObject({ region: ["ET01"], zone: ["ET0101"], woreda: ["ET010108"], kebele: [], limit: 1, include_attendance: false });
  });

  it("sends no area for a user whose /me gives none (an Admin sees every Development Agent)", async () => {
    fetchMock.mockImplementation(async () => json({ data: [], meta: { total: 7 } }));
    useAuthStore.setState((s) => ({ profile: { ...(s.profile ?? {}), location: undefined } as typeof s.profile }));

    await fetchKpis(["agents"], { from: "2026-11-01", to: "2026-11-28" });

    expect(JSON.parse(String(fetchMock.mock.calls[0][1]!.body))).toMatchObject({ region: [], zone: [], woreda: [], kebele: [] });
  });

  it("marks only the tile whose call failed", async () => {
    fetchMock.mockImplementation(async (input) => (String(input).includes("/grievances?") ? json({ status: "error", message: "Grievance Service unavailable" }, 503) : json({ data: [], meta: { total: 0 } })));

    const kpis = await fetchKpis(["visitsCompleted", "raisedGrievances"], { from: "2026-11-01", to: "2026-11-28" });

    expect(kpis.visitsCompleted).toEqual({ value: 0 });
    expect(kpis.raisedGrievances.value).toBeNull();
    expect(kpis.raisedGrievances.error).toBeTruthy();
  });
});
