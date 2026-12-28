import type { ApiAttendanceDay } from "@/features/agents";

export type AttendanceTab = "today" | "week" | "month" | "custom";

export interface CustomRangeState {
  start: string;
  end: string;
  totalDays: number;
  workingDays: number;
  label: string;
}

export interface AttendanceAgent {
  /** The DA-ID. */
  id: string;
  /** The DA's portal User, which GET /attendance-punches takes; null without one. */
  user: string | null;
  name: string;
  role: string;
  kebele: string;
  initials: string;
  phone: string;
  /** The DA's posting as geo Master Data codes, for the area filters. */
  areas?: { region: string | null; zone: string | null; woreda: string | null; kebele: string | null };
  /** The same areas by name, for filter labels. */
  areaNames?: { region: string | null; zone: string | null; woreda: string | null; kebele: string | null };
}

export interface TodayAttendanceRecord {
  sNo: number;
  agent: AttendanceAgent;
  status: "Checked In" | "Not Checked In";
  checkIn: string;
  checkOut: string;
  hours: string;
}

export interface WeekDayAttendance {
  date: string;
  iso: string;
  dayName: string;
  dayNum: number;
  isToday?: boolean;
  isWeekend?: boolean;
  status: "Checked In" | "Not Checked In" | "Off" | "Upcoming";
  checkIn?: string;
  checkOut?: string;
  hours?: string;
  minutesWorked?: number;
  location?: string;
}

export interface WeeklyAttendanceRecord {
  agent: AttendanceAgent;
  days: WeekDayAttendance[];
}

export type MonthDayStatus = "checked-in" | "not-checked-in" | "off" | "upcoming";

export interface MonthlyAttendanceRecord {
  agent: AttendanceAgent;
  days: Record<number, MonthDayStatus>;
  checkedInDays: number;
  notCheckedInDays: number;
  rate: number;
  avgCheckIn: string;
}

export interface SingleAgentCalendarDay {
  dayNum: number;
  dayName: string;
  dateStr: string;
  status: MonthDayStatus;
  checkInTime?: string;
  checkOutTime?: string;
  isToday?: boolean;
  isWeekend?: boolean;
}


export interface AgentWeeklyStats {
  checkedIn: number;
  notCheckedIn: number;
  hoursSoFar: string;
}

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const FULL_MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const SHORT_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const UPPER_WEEK_DAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"];

export function getTodayDate(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

export function formatIsoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function getTodayIso(): string {
  return formatIsoDate(getTodayDate());
}

export function formatShortDateLabel(iso: string): string {
  const d = parseIsoDate(iso);
  return `${SHORT_DAYS[d.getDay()]}, ${String(d.getDate()).padStart(2, "0")} ${SHORT_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export function getTodayLabel(): string {
  return formatShortDateLabel(getTodayIso());
}

export function formatDayMonth(iso: string): string {
  const d = parseIsoDate(iso);
  return `${d.getDate()} ${SHORT_MONTHS[d.getMonth()]}`;
}

export function getWeekStartMonday(d: Date): Date {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dayOfWeek = copy.getDay(); // 0 = Sun, 1 = Mon, ...
  const diff = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  copy.setDate(copy.getDate() + diff);
  return copy;
}

export function getCurrentWeekStartIso(): string {
  return formatIsoDate(getWeekStartMonday(getTodayDate()));
}

export function formatWeekLabel(weekStartIso: string): string {
  const mon = parseIsoDate(weekStartIso);
  const sun = new Date(mon);
  sun.setDate(mon.getDate() + 6);
  const monDay = String(mon.getDate()).padStart(2, "0");
  const sunDay = String(sun.getDate()).padStart(2, "0");
  if (mon.getMonth() === sun.getMonth()) {
    return `${monDay} – ${sunDay} ${SHORT_MONTHS[sun.getMonth()]} ${sun.getFullYear()}`;
  }
  return `${monDay} ${SHORT_MONTHS[mon.getMonth()]} – ${sunDay} ${SHORT_MONTHS[sun.getMonth()]} ${sun.getFullYear()}`;
}

export function formatWeekSubBarLabel(weekStartIso: string): string {
  const mon = parseIsoDate(weekStartIso);
  const sun = new Date(mon);
  sun.setDate(mon.getDate() + 6);
  const crossMonth = mon.getMonth() !== sun.getMonth();
  const monStr = `Mon ${mon.getDate()}${crossMonth ? ` ${SHORT_MONTHS[mon.getMonth()]}` : ""}`;
  const sunStr = `Sun ${sun.getDate()}${crossMonth ? ` ${SHORT_MONTHS[sun.getMonth()]}` : ""}`;
  return `${monStr} – ${sunStr} · weekends are off`;
}

export function getRecentDaysList(count = 7): { label: string; iso: string }[] {
  const today = getTodayDate();
  return Array.from({ length: count }, (_, idx) => {
    const d = new Date(today);
    d.setDate(today.getDate() - (count - 1 - idx));
    const iso = formatIsoDate(d);
    return { label: formatShortDateLabel(iso), iso };
  });
}

export function getRecentWeeksList(count = 6): { label: string; startIso: string }[] {
  const currentMonday = getWeekStartMonday(getTodayDate());
  return Array.from({ length: count }, (_, idx) => {
    const mon = new Date(currentMonday);
    mon.setDate(currentMonday.getDate() - (count - 1 - idx) * 7);
    const startIso = formatIsoDate(mon);
    return { label: formatWeekLabel(startIso), startIso };
  });
}

export function formatShortMonthYear(monthIndex: number, year: number): string {
  return `${SHORT_MONTHS[monthIndex]} ${year}`;
}

export function formatFullMonthYear(monthIndex: number, year: number): string {
  return `${FULL_MONTHS[monthIndex]} ${year}`;
}

export function getRecentMonthsList(count = 4): { label: string; monthIndex: number; year: number }[] {
  const today = getTodayDate();
  return Array.from({ length: count }, (_, idx) => {
    const d = new Date(today.getFullYear(), today.getMonth() - (count - 1 - idx), 1);
    return {
      label: formatShortMonthYear(d.getMonth(), d.getFullYear()),
      monthIndex: d.getMonth(),
      year: d.getFullYear(),
    };
  });
}

/**
 * Where the page reads attendance from: the team (GET /agents/my-team) and each DA's days with a punch
 * (GET /attendance-punches) for the dates on screen. A day without a row had no punch.
 */
export interface AttendanceSource {
  agents: AttendanceAgent[];
  day: (agentId: string, iso: string) => ApiAttendanceDay | undefined;
}

export const EMPTY_SOURCE: AttendanceSource = { agents: [], day: () => undefined };

function parseHoursToMinutes(hoursStr: string): number {
  const match = hoursStr.match(/(\d{1,5})h\s{0,5}(\d{1,5})m/);
  if (!match) return 0;
  return Number(match[1]) * 60 + Number(match[2]);
}

function formatMinutesToHours(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${h}h ${String(m).padStart(2, "0")}m`;
}

/** "08:51:00" → "08:51". */
const hhmm = (time: string | null | undefined) => (time ? time.slice(0, 5) : undefined);
const toMinutes = (time: string) => {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
};
const nowMinutes = () => {
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes();
};

export interface AgentDayAttendanceDetail {
  iso: string;
  dateLabel: string;
  dayName: string;
  dayNum: number;
  isToday: boolean;
  isWeekend: boolean;
  status: "Checked In" | "Not Checked In" | "Off" | "Upcoming";
  checkIn?: string;
  /** "..." while today's check-in is still open. */
  checkOut?: string;
  hours: string;
  minutesWorked: number;
  location?: string;
}

/**
 * One DA's day from the API: Checked In when the day has a Punch In (weekends too), Upcoming after today, Off on a
 * weekend without one, else Not Checked In. Hours are the API's hours_logged; an open check-in today counts until now.
 */
export function getAgentDayAttendance(
  src: AttendanceSource,
  agent: AttendanceAgent,
  iso: string,
  todayIso: string = getTodayIso()
): AgentDayAttendanceDetail {
  const dateObj = parseIsoDate(iso);
  const monthIndex = dateObj.getMonth();
  const day = dateObj.getDate();
  const dayOfWeek = dateObj.getDay(); // 0 = Sun, 6 = Sat
  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
  const isToday = iso === todayIso;
  const monFirstIdx = (dayOfWeek + 6) % 7;

  const base = {
    iso,
    dateLabel: `${day} ${SHORT_MONTHS[monthIndex]}`,
    dayName: UPPER_WEEK_DAYS[monFirstIdx],
    dayNum: day,
    isToday,
    isWeekend,
  };

  if (iso > todayIso) return { ...base, status: "Upcoming", hours: "—", minutesWorked: 0 };

  const rec = src.day(agent.id, iso);
  const checkIn = hhmm(rec?.check_in);
  if (rec && checkIn) {
    const checkOut = hhmm(rec.check_out);
    const minutesWorked = rec.hours_logged
      ? parseHoursToMinutes(rec.hours_logged)
      : checkOut
        ? Math.max(0, toMinutes(checkOut) - toMinutes(checkIn))
        : isToday
          ? Math.max(0, nowMinutes() - toMinutes(checkIn))
          : 0;
    const known = !!rec.hours_logged || !!checkOut || isToday;
    return {
      ...base,
      status: "Checked In",
      checkIn,
      checkOut: checkOut ?? (isToday ? "..." : undefined),
      hours: known ? formatMinutesToHours(minutesWorked) : "—",
      minutesWorked,
      location: agent.kebele,
    };
  }

  if (isWeekend) return { ...base, status: "Off", hours: "—", minutesWorked: 0 };
  return { ...base, status: "Not Checked In", hours: "—", minutesWorked: 0 };
}

export function getTodayAttendanceForDate(
  src: AttendanceSource,
  dateIso: string = getTodayIso(),
  todayIso: string = getTodayIso()
): TodayAttendanceRecord[] {
  return src.agents.map((agent, idx) => {
    const detail = getAgentDayAttendance(src, agent, dateIso, todayIso);
    const isCheckedIn = detail.status === "Checked In";
    return {
      sNo: idx + 1,
      agent,
      status: isCheckedIn ? "Checked In" : "Not Checked In",
      checkIn: detail.checkIn ?? "—",
      checkOut: detail.checkOut && detail.checkOut !== "..." ? detail.checkOut : "—",
      hours: isCheckedIn ? detail.hours : "—",
    };
  });
}

export function getWeeklyAttendance(
  src: AttendanceSource,
  weekStartIso: string = getCurrentWeekStartIso(),
  todayIso: string = getTodayIso()
): WeeklyAttendanceRecord[] {
  const start = parseIsoDate(weekStartIso);

  return src.agents.map((agent) => {
    const days: WeekDayAttendance[] = Array.from({ length: 7 }, (_, i) => {
      const cur = new Date(start);
      cur.setDate(start.getDate() + i);
      const curIso = formatIsoDate(cur);
      const detail = getAgentDayAttendance(src, agent, curIso, todayIso);

      return {
        date: detail.dateLabel,
        iso: curIso,
        dayName: UPPER_WEEK_DAYS[i],
        dayNum: cur.getDate(),
        isToday: detail.isToday,
        isWeekend: i >= 5,
        status: detail.status,
        checkIn: detail.checkIn,
        checkOut: detail.checkOut,
        hours: detail.hours,
        minutesWorked: detail.minutesWorked,
        location: detail.location,
      };
    });

    return { agent, days };
  });
}

export function getWeeklyStats(records: WeeklyAttendanceRecord[]): {
  checkedIn: number;
  notCheckedIn: number;
  rate: number;
  hoursSoFar: string;
} {
  let checkedIn = 0;
  let notCheckedIn = 0;
  let totalMinutes = 0;

  for (const record of records) {
    for (const day of record.days) {
      if (day.status === "Checked In") {
        checkedIn++;
        totalMinutes += day.minutesWorked || 0;
      } else if (day.status === "Not Checked In") {
        notCheckedIn++;
      }
    }
  }

  const totalPassed = checkedIn + notCheckedIn;
  const rate = totalPassed > 0 ? Math.round((checkedIn / totalPassed) * 100) : 0;

  return {
    checkedIn,
    notCheckedIn,
    rate,
    hoursSoFar: formatMinutesToHours(totalMinutes),
  };
}

export function getMonthlyAttendance(
  src: AttendanceSource,
  monthIndex: number = getTodayDate().getMonth(),
  year: number = getTodayDate().getFullYear(),
  todayIso: string = getTodayIso()
): MonthlyAttendanceRecord[] {
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();

  return src.agents.map((agent) => {
    const days: Record<number, MonthDayStatus> = {};
    let checkedInDays = 0;
    let notCheckedInDays = 0;
    const checkIns: number[] = [];

    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const detail = getAgentDayAttendance(src, agent, iso, todayIso);

      if (detail.status === "Off") {
        days[day] = "off";
      } else if (detail.status === "Upcoming") {
        days[day] = "upcoming";
      } else if (detail.status === "Not Checked In") {
        days[day] = "not-checked-in";
        notCheckedInDays++;
      } else {
        days[day] = "checked-in";
        checkedInDays++;
        if (detail.checkIn) checkIns.push(toMinutes(detail.checkIn));
      }
    }

    const totalWorkingPassed = checkedInDays + notCheckedInDays;
    const rate = totalWorkingPassed > 0 ? Math.round((checkedInDays / totalWorkingPassed) * 100) : 0;
    const avg = checkIns.length ? Math.round(checkIns.reduce((s, m) => s + m, 0) / checkIns.length) : null;

    return {
      agent,
      days,
      checkedInDays,
      notCheckedInDays,
      rate,
      avgCheckIn: avg === null ? "—" : `${String(Math.floor(avg / 60)).padStart(2, "0")}:${String(avg % 60).padStart(2, "0")}`,
    };
  });
}

export function getSingleAgentCalendar(
  src: AttendanceSource,
  agentId: string,
  monthIndex: number = getTodayDate().getMonth(),
  year: number = getTodayDate().getFullYear()
): SingleAgentCalendarDay[] {
  const agent = src.agents.find((a) => a.id === agentId);
  if (!agent) return [];
  const todayIso = getTodayIso();
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();

  const days: SingleAgentCalendarDay[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const dateObj = new Date(year, monthIndex, d);
    const detail = getAgentDayAttendance(src, agent, iso, todayIso);

    const status: MonthDayStatus =
      detail.status === "Off"
        ? "off"
        : detail.status === "Upcoming"
        ? "upcoming"
        : detail.status === "Not Checked In"
        ? "not-checked-in"
        : "checked-in";

    days.push({
      dayNum: d,
      dayName: SHORT_DAYS[dateObj.getDay()],
      dateStr: `${d} ${SHORT_MONTHS[monthIndex]} ${year}`,
      status,
      checkInTime: detail.checkIn,
      checkOutTime: detail.checkOut === "..." ? undefined : detail.checkOut,
      isToday: detail.isToday,
      isWeekend: detail.isWeekend,
    });
  }
  return days;
}

/** One row of the attendance export. Times and hours are empty when there is none. */
export interface AttendanceExportRow {
  date: string;
  day: string;
  daId: string;
  agent: string;
  kebele: string;
  status: AgentDayAttendanceDetail["status"];
  checkIn: string;
  checkOut: string;
  hours: string;
}

/**
 * The export: one row per selected DA per day from `from` to `to`, read from the loaded attendance; days after today
 * are left out. No selection exports the whole team.
 */
export function attendanceExportRows(
  src: AttendanceSource,
  agentIds: Set<string>,
  from: string,
  to: string,
  todayIso: string = getTodayIso()
): AttendanceExportRow[] {
  const agents = agentIds.size > 0 ? src.agents.filter((a) => agentIds.has(a.id)) : src.agents;
  const last = to < todayIso ? to : todayIso;
  const rows: AttendanceExportRow[] = [];
  for (const d = parseIsoDate(from); formatIsoDate(d) <= last; d.setDate(d.getDate() + 1)) {
    const iso = formatIsoDate(d);
    for (const agent of agents) {
      const day = getAgentDayAttendance(src, agent, iso, todayIso);
      rows.push({
        date: iso,
        day: SHORT_DAYS[d.getDay()],
        daId: agent.id,
        agent: agent.name,
        kebele: agent.kebele,
        status: day.status,
        checkIn: day.checkIn ?? "",
        checkOut: day.checkOut && day.checkOut !== "..." ? day.checkOut : "",
        hours: day.hours === "—" ? "" : day.hours,
      });
    }
  }
  return rows;
}
