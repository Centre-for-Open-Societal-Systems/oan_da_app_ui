import { describe, expect, it } from "vitest";
import type { ApiAttendanceDay } from "@/features/agents";
import { attendanceExportRows, getAgentDayAttendance, getMonthlyAttendance, getTodayAttendanceForDate, type AttendanceAgent, type AttendanceSource } from "./attendanceData";

const AGENT: AttendanceAgent = { id: "DA-1", user: "da1@iam.internal", name: "Tadesse Alemu", role: "Development Agent", kebele: "Bako Tibe", initials: "TA", phone: "" };
const row = (date: string, check_in: string | null, check_out: string | null = null, hours_logged: string | null = null): ApiAttendanceDay => ({
  user: AGENT.user!,
  punched_date: date,
  status: check_in ? "Checked In" : null,
  check_in,
  check_out,
  hours_logged,
});
const source = (rows: ApiAttendanceDay[]): AttendanceSource => ({
  agents: [AGENT],
  day: (id, iso) => (id === AGENT.id ? rows.find((r) => r.punched_date === iso) : undefined),
});

// 2026-11-30 is a Monday, 2026-11-28 a Saturday; "today" is 2026-12-02.
const TODAY = "2026-12-02";

describe("attendance from GET /attendance-punches", () => {
  it("reads a closed day's punches and hours", () => {
    const day = getAgentDayAttendance(source([row("2026-11-30", "08:51:00", "17:05:00", "8h 14m")]), AGENT, "2026-11-30", TODAY);
    expect(day).toMatchObject({ status: "Checked In", checkIn: "08:51", checkOut: "17:05", hours: "8h 14m", minutesWorked: 494 });
  });

  it("marks a weekday without a punch as not checked in, a weekend as off, a later day as upcoming", () => {
    const src = source([]);
    expect(getAgentDayAttendance(src, AGENT, "2026-11-30", TODAY).status).toBe("Not Checked In");
    expect(getAgentDayAttendance(src, AGENT, "2026-11-28", TODAY).status).toBe("Off");
    expect(getAgentDayAttendance(src, AGENT, "2026-12-03", TODAY).status).toBe("Upcoming");
  });

  it("counts a weekend punch and leaves a past open day without hours", () => {
    const day = getAgentDayAttendance(source([row("2026-11-28", "09:00:00")]), AGENT, "2026-11-28", TODAY);
    expect(day).toMatchObject({ status: "Checked In", checkIn: "09:00", checkOut: undefined, hours: "—" });
  });

  it("builds the day table and the month summary from the same rows", () => {
    const src = source([row(TODAY, "08:30:00"), row("2026-12-01", "08:00:00", "16:00:00", "8h 0m")]);
    expect(getTodayAttendanceForDate(src, TODAY, TODAY)[0]).toMatchObject({ status: "Checked In", checkIn: "08:30", checkOut: "—" });
    const [month] = getMonthlyAttendance(src, 11, 2026, TODAY);
    expect(month).toMatchObject({ checkedInDays: 2, notCheckedInDays: 0, rate: 100, avgCheckIn: "08:15" });
  });

  it("exports one row per agent per day up to today", () => {
    const src = source([row("2026-12-01", "08:00:00", "16:00:00", "8h 0m"), row(TODAY, "08:30:00")]);
    const rows = attendanceExportRows(src, new Set(), "2026-11-30", "2026-12-06", TODAY);
    expect(rows.map((r) => [r.date, r.status, r.checkIn, r.checkOut])).toEqual([
      ["2026-11-30", "Not Checked In", "", ""],
      ["2026-12-01", "Checked In", "08:00", "16:00"],
      ["2026-12-02", "Checked In", "08:30", ""],
    ]);
    expect(rows[1]).toMatchObject({ day: "Tue", daId: "DA-1", agent: "Tadesse Alemu", kebele: "Bako Tibe", hours: "8h 00m" });
    expect(attendanceExportRows(src, new Set(["DA-2"]), "2026-12-01", "2026-12-01", TODAY)).toEqual([]);
  });
});
