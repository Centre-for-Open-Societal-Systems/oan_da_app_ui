import { beforeEach, describe, expect, it, vi } from "vitest";

const { authRequest, openAuthFile } = vi.hoisted(() => ({ authRequest: vi.fn(), openAuthFile: vi.fn() }));
vi.mock("@/features/auth", () => ({ authRequest, openAuthFile }));

import { listFarmerVisitDocuments, openFarmerVisitDocument } from "./visitDocumentsApi";

beforeEach(() => {
  authRequest.mockReset();
  openAuthFile.mockReset();
});

describe("farmer visit documents", () => {
  it("lists the farmer's visit documents", async () => {
    const row = { id: "a1b2c3d4e5", name: "plot.png", kind: "Crop", captured_at: "2026-11-19T09:15:00", visit_id: "DA-VIS-2026-0000001", farmer_id: "FR-1" };
    authRequest.mockResolvedValueOnce({ data: [row], meta: { total: 1 } });
    await expect(listFarmerVisitDocuments("FR-1")).resolves.toEqual([row]);
    expect(authRequest).toHaveBeenCalledWith("/da-services/farmers/FR-1/attachments?limit=500&start=0");
  });

  it("opens one inline through the view route", async () => {
    const tab = {} as Window;
    await openFarmerVisitDocument("FR-1", { id: "a1b2c3d4e5", name: "plot.png" }, tab);
    expect(openAuthFile).toHaveBeenCalledWith("/da-services/farmers/FR-1/attachments/a1b2c3d4e5/view", "plot.png", tab);
  });
});
