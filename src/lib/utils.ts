import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Today in the browser's time zone, "2026-10-15": the value a date input takes. */
export const todayIso = (now = new Date()) =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

/**
 * A copy of the rows, newest first by `key`: an ISO timestamp, or a numbered id (KB-CAT-00012, DA-VIS-12) that the
 * backend hands out in order. Digit runs compare as numbers; rows without a key go last.
 */
export function newestFirst<T>(rows: readonly T[], key: (row: T) => string | null | undefined): T[] {
  return [...rows].sort((a, b) => {
    const x = key(a) ?? "";
    const y = key(b) ?? "";
    if (!x || !y) return x ? -1 : y ? 1 : 0;
    return y.localeCompare(x, undefined, { numeric: true });
  });
}
