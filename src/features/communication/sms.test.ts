import { describe, expect, it } from "vitest";
import { isUnicodeSms, MAX_BROADCAST_MESSAGE, smsCounter, smsSegments } from "./sms";

describe("SMS length", () => {
  it("counts plain text in 160 / 153 character segments", () => {
    expect(smsSegments("")).toBe(1);
    expect(smsSegments("a".repeat(160))).toBe(1);
    expect(smsSegments("a".repeat(161))).toBe(2);
    expect(smsSegments("a".repeat(306))).toBe(2);
    expect(smsSegments("a".repeat(307))).toBe(3);
    expect(smsSegments("a".repeat(MAX_BROADCAST_MESSAGE))).toBe(3);
  });

  it("counts Amharic as Unicode, 70 / 67 characters a segment", () => {
    const am = "ሰላም";
    expect(isUnicodeSms(am)).toBe(true);
    expect(isUnicodeSms("Collect vouchers at the Woreda office.")).toBe(false);
    expect(smsSegments("ሀ".repeat(70))).toBe(1);
    expect(smsSegments("ሀ".repeat(71))).toBe(2);
  });

  it("writes the counter with the limit", () => {
    expect(smsCounter("Hello", MAX_BROADCAST_MESSAGE)).toBe("5 / 459 characters · 1 SMS segment");
    expect(smsCounter("ሀ".repeat(80))).toBe("80 characters · 2 SMS segments (Unicode)");
  });
});
