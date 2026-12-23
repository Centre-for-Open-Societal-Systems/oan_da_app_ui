// The Date Range of the Visits table's Advanced Filters, as GET /visits takes it.

/** "2026-12-02"; "" for an open end. */
export interface VisitRange {
  from: string;
  to: string;
}

export const NO_VISIT_RANGE: VisitRange = { from: "", to: "" };

export const hasVisitRange = (range: VisitRange) => !!(range.from || range.to);

// GET /visits narrows by `from` and `to` only when both are sent (one alone is ignored), so an open end is sent as a
// date no visit is before / after.
const OPEN_START = "1970-01-01";
const OPEN_END = "2999-12-31";

/** The range as the request's `from` / `to`; null when no range is set. */
export function visitRangeQuery(range: VisitRange): { from: string; to: string } | null {
  if (!hasVisitRange(range)) return null;
  // Typed the wrong way round: the earlier day is the start.
  const [from, to] = range.from && range.to && range.from > range.to ? [range.to, range.from] : [range.from, range.to];
  return { from: from || OPEN_START, to: to || OPEN_END };
}

const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** "2 Dec 2026", "2 Dec 2026 to 9 Dec 2026", "from 2 Dec 2026" or "up to 9 Dec 2026"; "" when no range is set. */
export function visitRangeLabel(range: VisitRange): string {
  const q = visitRangeQuery(range);
  if (!q) return "";
  if (q.from === OPEN_START) return `up to ${day(q.to)}`;
  if (q.to === OPEN_END) return `from ${day(q.from)}`;
  return q.from === q.to ? day(q.from) : `${day(q.from)} to ${day(q.to)}`;
}
