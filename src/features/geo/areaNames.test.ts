import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const listKbGeo = vi.fn();
vi.mock("@/features/communication", () => ({ listKbGeo: (...args: unknown[]) => listKbGeo(...args) }));

import { areaName, isAreaCode, knownAreaName, loadAreaNames } from "./areaNames";

describe("loadAreaNames", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    listKbGeo.mockReset();
  });
  afterEach(() => vi.useRealTimers());

  it("reads a Woreda's name from the list of its Zone", async () => {
    listKbGeo.mockResolvedValueOnce([{ code: "ET050101", name: "Jijiga", parent: "ET0501" }]);
    await loadAreaNames(["ET050101"]);
    expect(listKbGeo).toHaveBeenCalledWith("woreda", "ET0501");
    expect(areaName("ET050101")).toBe("Jijiga");
    expect(knownAreaName("ET050101")).toBe("Jijiga");
  });

  it("reads the list again when the read fails, so the name is not left as its code", async () => {
    listKbGeo.mockRejectedValueOnce(new Error("502")).mockResolvedValueOnce([{ code: "ET060101", name: "Assosa", parent: "ET0601" }]);
    const read = loadAreaNames(["ET060101"]);
    await vi.runAllTimersAsync();
    await read;
    expect(listKbGeo).toHaveBeenCalledTimes(2);
    expect(areaName("ET060101")).toBe("Assosa");
  });

  it("gives up after three tries without throwing; the code is shown", async () => {
    listKbGeo.mockRejectedValue(new Error("502"));
    const read = loadAreaNames(["ET070101"]);
    await vi.runAllTimersAsync();
    await expect(read).resolves.toBeUndefined();
    expect(listKbGeo).toHaveBeenCalledTimes(3);
    expect(knownAreaName("ET070101")).toBeUndefined();
    expect(areaName("ET070101")).toBe("ET070101");
  });

  it("does not read a value that is not a geo code", async () => {
    await loadAreaNames(["Haremaya", "41006888015", null]);
    expect(listKbGeo).not.toHaveBeenCalled();
    expect(isAreaCode("Haremaya")).toBe(false);
    expect(isAreaCode("ET041006")).toBe(true);
  });
});
