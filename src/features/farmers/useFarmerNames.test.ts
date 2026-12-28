import { describe, expect, it, vi } from "vitest";

const { listFarmers, fetchFarmerDetails } = vi.hoisted(() => ({ listFarmers: vi.fn(), fetchFarmerDetails: vi.fn() }));
vi.mock("./farmersApi", async (orig) => ({ ...(await orig<typeof import("./farmersApi")>()), listFarmers, fetchFarmerDetails }));

import { lookupFarmerName } from "./useFarmerNames";

const row = (functional_record_id: string, record_name: string) => ({ internal_record_id: `uuid-${functional_record_id}`, functional_record_id, record_name });

describe("lookupFarmerName", () => {
  it("takes the exact Farmer-ID match from the search and asks only once per ID", async () => {
    listFarmers.mockResolvedValueOnce({ items: [row("FR-12", "Wrong Match"), row("FR-1", "Abebe Bekele")], total: 2, totalPages: 1 });
    await expect(lookupFarmerName("FR-1")).resolves.toBe("Abebe Bekele");
    await expect(lookupFarmerName(" FR-1 ")).resolves.toBe("Abebe Bekele");
    expect(listFarmers).toHaveBeenCalledTimes(1);
    expect(listFarmers).toHaveBeenCalledWith({ searchText: "FR-1", pageSize: 5, recordStatus: "ALL" });
  });

  it("is null when the registry has no such farmer, and asks again after a failure", async () => {
    listFarmers.mockResolvedValueOnce({ items: [], total: 0, totalPages: 1 });
    await expect(lookupFarmerName("FR-404")).resolves.toBeNull();

    listFarmers.mockRejectedValueOnce(new Error("502")).mockResolvedValueOnce({ items: [row("FR-9", "Hana Girma")], total: 1, totalPages: 1 });
    await expect(lookupFarmerName("FR-9")).resolves.toBeNull();
    await expect(lookupFarmerName("FR-9")).resolves.toBe("Hana Girma");
  });
});

describe("a farmer id the list search does not find", () => {
  it("reads an internal UUID's name from the farmer's details", async () => {
    const uuid = "1f8c4fe6-a324-4b18-9031-94bfce6460b2";
    listFarmers.mockResolvedValueOnce({ items: [], total: 0, totalPages: 1 });
    fetchFarmerDetails.mockResolvedValueOnce({ internal_record_id: uuid, functional_record_id: "FR-5352471591", record_name: "Selamawit Dawit Tadesse" });
    await expect(lookupFarmerName(uuid)).resolves.toBe("Selamawit Dawit Tadesse");
    expect(fetchFarmerDetails).toHaveBeenCalledWith(uuid);
  });
});
