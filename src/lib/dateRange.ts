// The Date Range of the Advanced Filters drawer, for tables that narrow their own rows by a date column.

/** "2026-12-02"; "" for an open end. */
export interface DateRange {
  from: string;
  to: string;
}

export const NO_DATE_RANGE: DateRange = { from: "", to: "" };

export const hasDateRange = (range: DateRange) => !!(range.from || range.to);

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** The day of an ISO date or timestamp ("2026-09-15T14:30:00") or of a shown date ("15 Sep 2026, 14:30"); "" when it holds none. */
export function dayOf(value: string | null | undefined): string {
  if (!value) return "";
  const iso = /^(\d{4}-\d{2}-\d{2})/.exec(value);
  if (iso) return iso[1];
  const shown = /^(\d{1,2}) ([A-Za-z]{3})[a-z]* (\d{4})/.exec(value.trim());
  const month = shown ? MONTHS.indexOf(shown[2].toLowerCase()) : -1;
  if (!shown || month < 0) return "";
  return `${shown[3]}-${String(month + 1).padStart(2, "0")}-${shown[1].padStart(2, "0")}`;
}

/**
 * True when the span `start`..`end` (one day when `end` is left out) touches the range. With no range set every row
 * passes; with one set, a row without a date does not.
 */
export function inDateRange(range: DateRange, start: string | null | undefined, end: string | null | undefined = start): boolean {
  if (!hasDateRange(range)) return true;
  const first = dayOf(start);
  const last = dayOf(end) || first;
  if (!first) return false;
  // Typed the wrong way round: the earlier day is the start.
  const [from, to] = range.from && range.to && range.from > range.to ? [range.to, range.from] : [range.from, range.to];
  return (!from || last >= from) && (!to || first <= to);
}
