import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** An email address: one "@", then a domain of dot-separated parts. Written so a long input is checked in one pass. */
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;

/** `text` without the `char`s at its end. */
export function stripEnd(text: string, char: string): string {
  let end = text.length;
  while (end > 0 && text[end - 1] === char) end--;
  return text.slice(0, end);
}

/** Today in the browser's time zone, "2026-10-15": the value a date input takes. */
export const todayIso = (now = new Date()) =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

/** Now in the browser's time zone, "2026-10-15 09:30:00": the site-local datetime the backend takes. */
export const localDateTime = (now = new Date()) =>
  `${todayIso(now)} ${[now.getHours(), now.getMinutes(), now.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":")}`;

/** Starts like a date: "2026-11-15", "2026-11-15 12:00:00", "2026-11-15T09:00:00+03:00". */
const DATE_LIKE = /^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)?(?:Z|[+-]\d{2}:?\d{2})?$/;

/**
 * Milliseconds of a date-like key, or null when it is not one. "2026-11-15 12:00:00" (the backend's format) and
 * "2026-11-15T12:00:00" read the same; a timezone offset or "Z" is honoured, a time without one is local time.
 */
export function timestampOf(value: string | null | undefined): number | null {
  const text = value?.trim();
  if (!text || !DATE_LIKE.test(text)) return null;
  const ms = Date.parse(text.replace(" ", "T"));
  return Number.isNaN(ms) ? null : ms;
}

/**
 * A copy of the rows, newest first by `key`: a timestamp (compared as a date, so mixed formats and timezone offsets
 * order correctly), or a numbered id (KB-CAT-00012, DA-VIS-12) that the backend hands out in order, whose digit runs
 * compare as numbers. Rows without a key go last; equal keys keep their order.
 */
export function newestFirst<T>(rows: readonly T[], key: (row: T) => string | null | undefined): T[] {
  return [...rows].sort((a, b) => {
    const x = key(a)?.trim() ?? "";
    const y = key(b)?.trim() ?? "";
    if (!x || !y) return x ? -1 : y ? 1 : 0;
    const tx = timestampOf(x);
    const ty = timestampOf(y);
    if (tx !== null && ty !== null) return ty - tx;
    return y.localeCompare(x, undefined, { numeric: true });
  });
}
