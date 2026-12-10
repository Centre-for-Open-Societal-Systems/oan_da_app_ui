// One read per key: while it is in flight, and for `ttlMs` after it succeeds, every caller shares its result. A failed
// read is not kept, so the next caller tries again. Used for reads that several components, or a page remounted on a tab
// change, ask for at once.

const reads = new Map<string, { at: number; promise: Promise<unknown> }>();

/** Forgets every kept result (tests, and a sign-out). */
export function resetSharedReads(): void {
  reads.clear();
}

export function sharedRead<T>(key: string, ttlMs: number, read: () => Promise<T>): Promise<T> {
  const known = reads.get(key);
  if (known && Date.now() - known.at < ttlMs) return known.promise as Promise<T>;
  const promise: Promise<T> = read().catch((err: unknown) => {
    if (reads.get(key)?.promise === promise) reads.delete(key);
    throw err;
  });
  reads.set(key, { at: Date.now(), promise });
  return promise;
}
