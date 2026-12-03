import { describe, expect, it } from "vitest";
import { localDateTime } from "@/lib/utils";
import { responseTime } from "./AnswersTile";

describe("response times", () => {
  it("shows Started / Completed to the minute, empty when there is none", () => {
    expect(responseTime("2026-12-03T09:41:05")).toBe("2026-12-03 09:41");
    expect(responseTime("2026-12-03 09:41:05.123456")).toBe("2026-12-03 09:41");
    expect(responseTime(null)).toBe("");
  });

  it("sends the capture times in the backend's Datetime format", () => {
    expect(localDateTime(new Date(2026, 11, 3, 9, 4, 5))).toBe("2026-12-03 09:04:05");
  });
});
