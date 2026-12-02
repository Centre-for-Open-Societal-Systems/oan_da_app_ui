import { authRequest } from "@/features/auth";

/** One day of GET /da-services/attendance-punches: the first Punch In and the last Punch Out of that day. */
export interface ApiAttendanceDay {
  user: string;
  user_name?: string | null;
  da_id?: string | null;
  kebele?: string | null;
  /** "2026-11-29". */
  punched_date: string;
  /** "Checked In" once there is a Punch In; null otherwise. */
  status?: string | null;
  /** "08:12:00"; null without a punch. */
  check_in: string | null;
  check_out: string | null;
  /** "8h 5m" once both punches exist. */
  hours_logged?: string | null;
}

export type AttendanceState = "Checked in" | "Checked out" | "Not checked in";

/** Today's attendance of one DA, as the My Teams table shows it. */
export interface TodayAttendance {
  state: AttendanceState;
  /** "08:12"; null without a punch. */
  checkIn: string | null;
  checkOut: string | null;
  hours: string | null;
}

const hhmm = (time: string | null | undefined) => (time ? time.slice(0, 5) : null);

/** A day row (or none) as the table's status: a Punch Out after the Punch In reads Checked out. */
export function toTodayAttendance(day: ApiAttendanceDay | undefined): TodayAttendance {
  const checkIn = hhmm(day?.check_in);
  const checkOut = hhmm(day?.check_out);
  return {
    state: checkOut ? "Checked out" : checkIn ? "Checked in" : "Not checked in",
    checkIn,
    checkOut,
    hours: day?.hours_logged ?? null,
  };
}

/**
 * GET /attendance-punches?user=&from_date=&to_date=: one row per day from `fromDate` to `toDate` (YYYY-MM-DD) on which
 * the user punched; days without a punch are not sent. `user` is the DA's portal User.
 */
export async function listAttendanceDays(user: string, fromDate: string, toDate: string): Promise<ApiAttendanceDay[]> {
  const params = new URLSearchParams({ user, from_date: fromDate, to_date: toDate, limit: "500" });
  const res = await authRequest<{ data: ApiAttendanceDay[] | null }>(`/da-services/attendance-punches?${params}`);
  return res.data ?? [];
}

/**
 * GET /attendance-punches?user=: today's attendance of one portal user (the backend takes today when no dates are sent).
 * `user` is the DA's portal User (the `user` of a my-team row).
 */
export async function fetchTodayAttendance(user: string): Promise<TodayAttendance> {
  const res = await authRequest<{ data: ApiAttendanceDay[] | null }>(`/da-services/attendance-punches?${new URLSearchParams({ user })}`);
  return toTodayAttendance(res.data?.[0]);
}
