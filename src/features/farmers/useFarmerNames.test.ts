import { describe, expect, it, vi } from "vitest";

const { listFarmers } = vi.hoisted(() => ({ listFarmers: vi.fn() }));
vi.mock("./farmersApi", async (orig) => ({ ...(await orig<typeof import("./farmersApi")>()), listFarmers }));

import { lookupFarmerName } from "./useFarmerNames";

const row = (functional_record_id: string, record_name: string) => ({ internal_record_id: `uuid-${functional_record_id}`, functional_record_id, record_name });

describe("lookupFarmerName", () => {
  it("takes the exact Farmer-ID match from the search and asks only once per ID", async () => {
    listFarmers.mockResolvedValueOnce({ items: [row("FR-12", "Wrong Match"), row("FR-1", "Abebe Bekele")], total: 2, totalPages: 1 });
    await expect(lookupFarmerName("FR-1")).resolves.toBe("Abebe Bekele");
    await expect(lookupFarmerName(" FR-1 ")).resolves.toBe("Abebe Bekele");
    expect(listFarmers).toHaveBeenCalledTimes(1);
    expect(listFarmers).toHaveBeenCalledWith({ searchText: "FR-1", pageSize: 5 });
  });

  it("is null when the registry has no such farmer, and asks again after a failure", async () => {
    listFarmers.mockResolvedValueOnce({ items: [], total: 0, totalPages: 1 });
    await expect(lookupFarmerName("FR-404")).resolves.toBeNull();

    listFarmers.mockRejectedValueOnce(new Error("502")).mockResolvedValueOnce({ items: [row("FR-9", "Hana Girma")], total: 1, totalPages: 1 });
    await expect(lookupFarmerName("FR-9")).resolves.toBeNull();
    await expect(lookupFarmerName("FR-9")).resolves.toBe("Hana Girma");
  });
});
