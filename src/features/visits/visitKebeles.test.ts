import { beforeEach, describe, expect, it, vi } from "vitest";

const { loadKebeleNames, state } = vi.hoisted(() => ({
  loadKebeleNames: vi.fn(async () => {}),
  state: { profile: { kebeles: [{ code: "ET01010805", name: "Lekatit" }] } as { kebeles?: { code: string; name: string }[] } | null },
}));
vi.mock("./kebeleNames", () => ({ loadKebeleNames }));
vi.mock("@/store/useAuthStore", () => ({ useAuthStore: { getState: () => state } }));

import type { ApiVisit } from "./api";
import { withVisitKebeles } from "./visitKebeles";

const visit = (over: Partial<ApiVisit>) => ({ name: "DA-VIS-1", da_id: "DA-000001", kebele: null, ...over }) as ApiVisit;

beforeEach(() => {
  state.profile = { kebeles: [{ code: "ET01010805", name: "Lekatit" }] };
});

describe("withVisitKebeles", () => {
  it("gives a visit without a Kebele the Kebele on /me, and keeps a Kebele the visit has", async () => {
    const out = await withVisitKebeles([visit({ name: "A" }), visit({ name: "B", kebele: "ET01010801" })]);
    expect(out.map((v) => v.kebele)).toEqual(["ET01010805", "ET01010801"]);
  });

  it("leaves the visits as they are when /me has no Kebele", async () => {
    state.profile = { kebeles: [] };
    const rows = [visit({})];
    await expect(withVisitKebeles(rows)).resolves.toBe(rows);
  });
});
