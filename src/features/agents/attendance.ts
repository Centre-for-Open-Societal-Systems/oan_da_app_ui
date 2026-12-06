import { authRequest, downloadAuthFile } from "@/features/auth";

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

/** The query GET /attendance-punches takes. */
export interface AttendanceQuery {
  /** The DA's portal User; the backend requires it. */
  user: string;
  /** YYYY-MM-DD; both or neither (neither = today on the server). */
  fromDate?: string;
  toDate?: string;
  /** Narrow the user's rows: by DA-ID, or by the area codes stamped on the punches (e.g. kebele "ET04100612"). */
  daId?: string;
  region?: string;
  zone?: string;
  woreda?: string;
  kebele?: string;
  /** Days per page (1..500, default 500 here) and offset. */
  limit?: number;
  start?: number;
}

/** The API's query string: empty values are left out. */
export function attendanceParams(q: AttendanceQuery): URLSearchParams {
  const pairs: [string, string | number | undefined][] = [
    ["user", q.user],
    ["from_date", q.fromDate],
    ["to_date", q.toDate],
    ["da_id", q.daId],
    ["region", q.region],
    ["zone", q.zone],
    ["woreda", q.woreda],
    ["kebele", q.kebele],
    ["limit", q.limit ?? 500],
    ["start", q.start],
  ];
  return new URLSearchParams(pairs.filter((p): p is [string, string | number] => p[1] !== undefined && p[1] !== "").map(([k, v]) => [k, String(v)]));
}

/**
 * GET /attendance-punches: one row per day on which the user punched, from `fromDate` to `toDate`, narrowed by the
 * other filters. Days without a punch are not sent.
 */
export async function listAttendanceDays(q: AttendanceQuery): Promise<ApiAttendanceDay[]> {
  const res = await authRequest<{ data: ApiAttendanceDay[] | null }>(`/da-services/attendance-punches?${attendanceParams(q)}`);
  return res.data ?? [];
}

/**
 * GET /attendance-punches?…&export=xlsx: the server's Excel of every daily row of one user for the range (the list's
 * filters; no paging). `user` is required, as for the list.
 */
export async function downloadAttendanceXlsx(q: Omit<AttendanceQuery, "limit" | "start">): Promise<void> {
  const params = attendanceParams(q);
  params.delete("limit");
  params.set("export", "xlsx");
  const range = q.fromDate && q.toDate ? `${q.fromDate}-to-${q.toDate}` : "today";
  await downloadAuthFile(`/da-services/attendance-punches?${params}`, `attendance-${range}.xlsx`);
}

/** Minutes between two "HH:MM" times, as "8h 5m"; null when either is missing or out comes first. */
function hoursBetween(checkIn: string | null, checkOut: string | null): string | null {
  if (!checkIn || !checkOut) return null;
  const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const diff = minutes(checkOut) - minutes(checkIn);
  return diff >= 0 ? `${Math.floor(diff / 60)}h ${diff % 60}m` : null;
}

/**
 * Today's attendance from a GET /agents/my-team row, which carries check_in / check_out for the site day ("HH:MM:SS",
 * null without a punch). Undefined when the row has no such fields (an older backend): then it is read per DA.
 */
export function teamRowAttendance(row: { check_in?: string | null; check_out?: string | null }): TodayAttendance | undefined {
  if (!("check_in" in row) && !("check_out" in row)) return undefined;
  const today = toTodayAttendance({ user: "", punched_date: "", check_in: row.check_in ?? null, check_out: row.check_out ?? null });
  return { ...today, hours: hoursBetween(today.checkIn, today.checkOut) };
}

/**
 * GET /attendance-punches?user=: today's attendance of one portal user (the backend takes today when no dates are sent).
 * `user` is the DA's portal User (the `user` of a my-team row).
 */
export async function fetchTodayAttendance(user: string): Promise<TodayAttendance> {
  const res = await authRequest<{ data: ApiAttendanceDay[] | null }>(`/da-services/attendance-punches?${new URLSearchParams({ user })}`);
  return toTodayAttendance(res.data?.[0]);
}
