import { afterEach, describe, expect, it, vi } from "vitest";
import { newOperationId } from "./opId";

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("newOperationId", () => {
  afterEach(() => vi.restoreAllMocks());

  it("gives a version 4 UUID, a new one each time", () => {
    const first = newOperationId();
    expect(first).toMatch(UUID_V4);
    expect(newOperationId()).not.toBe(first);
  });

  it("builds the UUID from getRandomValues where randomUUID is missing (plain http)", () => {
    const randomUUID = crypto.randomUUID;
    Object.defineProperty(crypto, "randomUUID", { value: undefined, configurable: true });
    const random = vi.spyOn(Math, "random");
    try {
      const first = newOperationId();
      expect(first).toMatch(UUID_V4);
      expect(newOperationId()).not.toBe(first);
      expect(random).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(crypto, "randomUUID", { value: randomUUID, configurable: true });
    }
  });
});
