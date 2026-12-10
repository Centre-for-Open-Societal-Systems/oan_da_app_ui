import { describe, expect, it, vi } from "vitest";
import { sharedRead } from "./sharedRead";

describe("sharedRead", () => {
  it("runs one read for callers that ask while it is in flight", async () => {
    const read = vi.fn(async () => "value");
    const [a, b] = await Promise.all([sharedRead("k1", 60_000, read), sharedRead("k1", 60_000, read)]);
    expect([a, b]).toEqual(["value", "value"]);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("keeps a successful result for the time to live, then reads again", async () => {
    const read = vi.fn(async () => 1);
    await sharedRead("k2", 60_000, read);
    await sharedRead("k2", 60_000, read);
    expect(read).toHaveBeenCalledTimes(1);

    await sharedRead("k3-expired", 0, read);
    await sharedRead("k3-expired", 0, read);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("does not keep a failed read", async () => {
    const read = vi.fn<() => Promise<string>>().mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce("ok");
    await expect(sharedRead("k4", 60_000, read)).rejects.toThrow("down");
    await expect(sharedRead("k4", 60_000, read)).resolves.toBe("ok");
    expect(read).toHaveBeenCalledTimes(2);
  });
});
