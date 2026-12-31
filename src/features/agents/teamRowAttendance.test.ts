import { describe, expect, it } from "vitest";
import { apiAgentToAgent, type ApiAgent } from "./api";
import { teamRowAttendance } from "./attendance";

const row = (extra: Partial<ApiAgent>): ApiAgent => ({ da_id: "DA-1", full_name: "Abebe", active_status: "Active", approval_status: "Published", ...extra });

describe("today's attendance from a My Team row", () => {
  it("reads check_in / check_out and works out the hours", () => {
    expect(teamRowAttendance({ check_in: "08:51:00", check_out: "17:05:00" })).toEqual({ state: "Checked out", checkIn: "08:51", checkOut: "17:05", hours: "8h 14m" });
    expect(teamRowAttendance({ check_in: "08:51:00", check_out: null })).toEqual({ state: "Checked in", checkIn: "08:51", checkOut: null, hours: null });
    expect(teamRowAttendance({ check_in: null, check_out: null })).toEqual({ state: "Not checked in", checkIn: null, checkOut: null, hours: null });
  });

  it("is undefined for a row without the fields (an older backend), so the page reads it per DA", () => {
    expect(teamRowAttendance({})).toBeUndefined();
    expect(apiAgentToAgent(row({})).today).toBeUndefined();
    expect(apiAgentToAgent(row({ check_in: "07:30:00", check_out: null, farmer_count: 124 }))).toMatchObject({ farmerCount: 124, today: { checkIn: "07:30" } });
  });
});
