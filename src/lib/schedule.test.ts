import { describe, expect, it } from "vitest";
import { scheduledAt, toSchedule, withScheduledAt } from "./schedule";

describe("scheduledAt", () => {
  it("joins the date and the time", () => {
    expect(scheduledAt({ scheduled_date: "2026-11-10", scheduled_time: "09:00:00" })).toBe("2026-11-10T09:00:00");
    expect(scheduledAt({ scheduled_date: "2026-11-10", scheduled_time: "9:05" })).toBe("2026-11-10T09:05:00");
  });

  it("reads a missing time as midnight", () => {
    expect(scheduledAt({ scheduled_date: "2026-11-10", scheduled_time: null })).toBe("2026-11-10T00:00:00");
    expect(scheduledAt({ scheduled_date: "2026-11-10" })).toBe("2026-11-10T00:00:00");
  });

  it("keeps scheduled_at on a row without a date, and is null with neither", () => {
    expect(scheduledAt({ scheduled_at: "2026-10-16T10:30:00" })).toBe("2026-10-16T10:30:00");
    expect(scheduledAt({ scheduled_date: null, scheduled_time: "09:00:00" })).toBeNull();
    expect(scheduledAt({})).toBeNull();
  });

  it("prefers the split fields over a stale scheduled_at", () => {
    expect(scheduledAt({ scheduled_date: "2026-11-10", scheduled_time: "09:00:00", scheduled_at: "2020-01-01T00:00:00" })).toBe("2026-11-10T09:00:00");
  });
});

describe("withScheduledAt and toSchedule", () => {
  it("adds scheduled_at to a row and keeps its other fields", () => {
    expect(withScheduledAt({ name: "DA-VIS-1", scheduled_date: "2026-11-10", scheduled_time: "14:15:00" })).toEqual({ name: "DA-VIS-1", scheduled_date: "2026-11-10", scheduled_time: "14:15:00", scheduled_at: "2026-11-10T14:15:00" });
  });

  it("names a form's date and time as the requests take them", () => {
    expect(toSchedule("2026-11-10", "09:00")).toEqual({ scheduled_date: "2026-11-10", scheduled_time: "09:00" });
  });
});
