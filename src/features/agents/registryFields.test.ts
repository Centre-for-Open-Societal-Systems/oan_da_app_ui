import { beforeEach, describe, expect, it, vi } from "vitest";

const { fetchAgentRecord } = vi.hoisted(() => ({ fetchAgentRecord: vi.fn() }));
vi.mock("./api", () => ({ fetchAgentRecord }));

import type { ApiAgent } from "./api";
import { lacksRegistryFields, withRegistryFields } from "./registryFields";

const row = (over: Partial<ApiAgent>): ApiAgent => ({ da_id: "DA-1", full_name: "Abebe", active_status: "", approval_status: "", ...over });

beforeEach(() => fetchAgentRecord.mockReset());

describe("withRegistryFields", () => {
  it("fills an empty Fayda ID, Specialisation and phone from the DA's registry record", async () => {
    fetchAgentRecord.mockResolvedValueOnce(row({ fayda_id: "1234567890123456", specialisation: "CROP_PRODUCTION", phone: "+251911000111" }));

    const [filled] = await withRegistryFields([row({ da_id: "DA-10", fayda_id: null, specialisation: "", phone: "+251900000000" })]);

    expect(fetchAgentRecord).toHaveBeenCalledWith("DA-10");
    expect(filled).toMatchObject({ fayda_id: "1234567890123456", specialisation: "CROP_PRODUCTION", phone: "+251900000000" });
  });

  it("reads nothing for complete rows or rows without a DA-ID", async () => {
    const complete = row({ da_id: "DA-11", fayda_id: "1", specialisation: "LIVESTOCK", phone: "+2519" });
    const noId = row({ da_id: "" });

    await expect(withRegistryFields([complete, noId])).resolves.toEqual([complete, noId]);
    expect(fetchAgentRecord).not.toHaveBeenCalled();
    expect(lacksRegistryFields(complete)).toBe(false);
  });

  it("keeps the row as it is when the record cannot be read", async () => {
    fetchAgentRecord.mockRejectedValueOnce(new Error("403"));
    const blank = row({ da_id: "DA-12" });

    await expect(withRegistryFields([blank])).resolves.toEqual([blank]);
  });
});
