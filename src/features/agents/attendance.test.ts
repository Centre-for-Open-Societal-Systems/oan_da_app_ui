import { describe, expect, it } from "vitest";
import { toTodayAttendance } from "./attendance";

const day = { user: "da1@x", punched_date: "2026-11-29", check_in: null, check_out: null };

describe("toTodayAttendance", () => {
  it("reads no row or no punch as not checked in", () => {
    expect(toTodayAttendance(undefined)).toEqual({ state: "Not checked in", checkIn: null, checkOut: null, hours: null });
    expect(toTodayAttendance(day).state).toBe("Not checked in");
  });

  it("shows the punch-in time while the DA is still checked in", () => {
    expect(toTodayAttendance({ ...day, check_in: "08:12:30", status: "Checked In" })).toEqual({ state: "Checked in", checkIn: "08:12", checkOut: null, hours: null });
  });

  it("reads a punch-out as checked out, with the hours logged", () => {
    expect(toTodayAttendance({ ...day, check_in: "08:12:30", check_out: "16:20:00", hours_logged: "8h 7m" }))
      .toEqual({ state: "Checked out", checkIn: "08:12", checkOut: "16:20", hours: "8h 7m" });
  });
});
