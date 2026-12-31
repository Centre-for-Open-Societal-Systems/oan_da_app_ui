// DA Services stores a visit's or gathering's schedule as two site-local fields, `scheduled_date` ("2026-11-10") and
// `scheduled_time` ("09:00:00"), and no longer sends `scheduled_at`. The screens read one timestamp, so every row is
// given a `scheduled_at` built from the two when it is read.

export interface ApiSchedule {
  scheduled_date?: string | null;
  scheduled_time?: string | null;
  /** What older rows carried; kept when a row has no scheduled_date. */
  scheduled_at?: string | null;
}

const two = (part: string | undefined) => (part ?? "").slice(0, 2).padStart(2, "0");

/** "2026-11-10" + "09:00:00" → "2026-11-10T09:00:00" (a missing time reads as midnight); null without a date. */
export function scheduledAt(row: ApiSchedule): string | null {
  const date = row.scheduled_date?.trim();
  if (!date) return row.scheduled_at || null;
  const [h, m, s] = (row.scheduled_time ?? "").trim().split(":");
  return `${date}T${two(h)}:${two(m)}:${two(s)}`;
}

/** The row with `scheduled_at` filled in from its date and time. */
export const withScheduledAt = <T extends ApiSchedule>(row: T): T & { scheduled_at: string | null } => ({ ...row, scheduled_at: scheduledAt(row) });

/** A form's date ("2026-11-10") and time ("09:00") as plan and reschedule requests take them. */
export const toSchedule = (date: string, time: string) => ({ scheduled_date: date, scheduled_time: time });
