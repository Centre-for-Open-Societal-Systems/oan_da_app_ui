import { useEffect, useState } from "react";

/** A countdown in whole seconds: `start(n)` begins it, `left` ticks down to 0, `reset()` stops it. */
export function useCountdown() {
  const [left, setLeft] = useState(0);

  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);

  return { left, start: setLeft, reset: () => setLeft(0) };
}
