import { describe, expect, it } from "vitest";
import type { Farmer } from "../types";
import { smsSplit } from "./usePlanGathering";

const farmer = (n: number, phone: string) => ({ id: `id-${n}`, regId: `FR-${n}`, name: `Farmer ${n}`, phone }) as Farmer;

describe("smsSplit", () => {
  const farmers = [farmer(1, "+251911000001"), farmer(2, ""), farmer(3, "  "), farmer(4, "0911000004")];

  it("counts the farmers with a phone number when the server lists no attendees", () => {
    expect(smsSplit(farmers)).toEqual({ smsQueued: 2, smsSkipped: ["Farmer 2", "Farmer 3"] });
  });

  it("follows the server's sms_status, which also skips a number it cannot use", () => {
    const attendees = [
      { farmer_id: "FR-1", farmer_name: "Farmer 1", phone: "+251911000001", sms_status: "Queued" },
      { farmer_id: "FR-2", farmer_name: "Farmer 2", sms_status: "Skipped" },
      { farmer_id: "FR-4", farmer_name: "Farmer 4", phone: "0911000004", sms_status: "Skipped" },
    ];
    expect(smsSplit(farmers, attendees)).toEqual({ smsQueued: 1, smsSkipped: ["Farmer 2", "Farmer 3", "Farmer 4"] });
  });

  it("has nobody skipped when every farmer has a phone number", () => {
    expect(smsSplit([farmer(1, "0911000001")])).toEqual({ smsQueued: 1, smsSkipped: [] });
  });
});
