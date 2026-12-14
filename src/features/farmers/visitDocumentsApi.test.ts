import { beforeEach, describe, expect, it, vi } from "vitest";

const { authRequest, fetchAuthFile } = vi.hoisted(() => ({ authRequest: vi.fn(), fetchAuthFile: vi.fn() }));
vi.mock("@/features/auth", () => ({ authRequest, fetchAuthFile }));

import { fetchFarmerVisitDocument, listFarmerVisitDocuments } from "./visitDocumentsApi";

beforeEach(() => {
  authRequest.mockReset();
  fetchAuthFile.mockReset();
});

describe("farmer visit documents", () => {
  it("lists the farmer's visit documents", async () => {
    const row = { id: "a1b2c3d4e5", name: "plot.png", kind: "Crop", captured_at: "2026-11-19T09:15:00", visit_id: "DA-VIS-2026-0000001", farmer_id: "FR-1" };
    authRequest.mockResolvedValueOnce({ data: [row], meta: { total: 1 } });
    await expect(listFarmerVisitDocuments("FR-1")).resolves.toEqual([row]);
    expect(authRequest).toHaveBeenCalledWith("/da-services/farmers/FR-1/attachments?limit=500&start=0");
  });

  it("reads one through the view route", async () => {
    await fetchFarmerVisitDocument("FR-1", { id: "a1b2c3d4e5", name: "plot.png" });
    expect(fetchAuthFile).toHaveBeenCalledWith("/da-services/farmers/FR-1/attachments/a1b2c3d4e5/view", "plot.png");
  });
});
