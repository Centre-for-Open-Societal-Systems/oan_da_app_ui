"use client";

import { useCallback, useEffect, useState, type RefObject } from "react";

/** Pixels of slack, so a strip scrolled to within a rounding error of an end counts as at that end. */
const EDGE = 2;

/**
 * For a horizontally scrolling strip (e.g. a row of tabs): whether it can scroll back / forward, and `scrollByPage`
 * to move it about one visible width that way. Kept up to date on scroll and on resize of the strip or its content.
 */
export function useScrollOverflow(ref: RefObject<HTMLElement | null>, contentKey?: unknown) {
  const [edges, setEdges] = useState({ canPrev: false, canNext: false });

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const canPrev = el.scrollLeft > EDGE;
    const canNext = el.scrollLeft + el.clientWidth < el.scrollWidth - EDGE;
    setEdges((prev) => (prev.canPrev === canPrev && prev.canNext === canNext ? prev : { canPrev, canNext }));
  }, [ref]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    measure();
    el.addEventListener("scroll", measure, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(el);
    for (const child of Array.from(el.children)) observer?.observe(child);
    window.addEventListener("resize", measure);
    return () => {
      el.removeEventListener("scroll", measure);
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [ref, measure, contentKey]);

  const scrollByPage = (dir: -1 | 1) => {
    const el = ref.current;
    if (el) el.scrollBy({ left: dir * Math.max(120, el.clientWidth * 0.8), behavior: "smooth" });
  };

  return { ...edges, scrollByPage };
}
