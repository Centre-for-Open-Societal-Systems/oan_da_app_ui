/** A value of a query string; undefined, null and "" are left out. */
export type QueryValue = string | number | boolean | null | undefined;

/** The query string of `params` with its "?", in the order given: `?a=1&b=2`. Empty when no value is left. */
export function queryString(params: Record<string, QueryValue>): string {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== null && value !== "") q.set(key, String(value));
  const s = q.toString();
  return s ? `?${s}` : "";
}
