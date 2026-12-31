/**
 * Log a request that failed but is handled quietly on screen (a fallback, a "—" cell), so it is still visible while
 * developing. Silent in production builds.
 */
export function logFailedRequest(what: string, err: unknown) {
  if (process.env.NODE_ENV === "development") console.warn(`${what} failed`, err);
}
