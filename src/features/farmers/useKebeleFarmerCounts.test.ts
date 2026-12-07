import { beforeEach, describe, expect, it, vi } from "vitest";

const { listFarmers } = vi.hoisted(() => ({ listFarmers: vi.fn() }));
vi.mock("./farmersApi", () => ({ listFarmers }));

import { countKebeleFarmers } from "./useKebeleFarmerCounts";

beforeEach(() => listFarmers.mockReset());

describe("countKebeleFarmers", () => {
  it("reads the Kebele's total from GET /farmers filtered by kebele_code, once per Kebele", async () => {
    listFarmers.mockResolvedValue({ items: [], total: 128, totalPages: 128 });

    await expect(countKebeleFarmers("ET01010801")).resolves.toBe(128);
    await expect(countKebeleFarmers("ET01010801")).resolves.toBe(128);

    expect(listFarmers).toHaveBeenCalledTimes(1);
    expect(listFarmers).toHaveBeenCalledWith({ pageSize: 1, filterBy: { kebele_code: { eq: "ET01010801" } } });
  });

  it("gives null on a failed read and tries again next time", async () => {
    listFarmers.mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce({ items: [], total: 7, totalPages: 7 });

    await expect(countKebeleFarmers("ET01010802")).resolves.toBeNull();
    await expect(countKebeleFarmers("ET01010802")).resolves.toBe(7);
  });

  it("asks nothing for an empty code", async () => {
    await expect(countKebeleFarmers(" ")).resolves.toBeNull();
    expect(listFarmers).not.toHaveBeenCalled();
  });
});
