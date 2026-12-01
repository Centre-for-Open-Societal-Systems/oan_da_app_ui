"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import type { Grievance } from "@/features/grievances";

const CARD_WIDTH = 320;

/**
 * The Details cell: the subject on one line, and on hover (or keyboard focus) a card with the full subject,
 * submitter, type and location. The card is portalled so the table's scroll container does not clip it.
 */
export function GrievanceDetailsCell({ grievance: g }: { grievance: Grievance }) {
  const [style, setStyle] = useState<CSSProperties | null>(null);
  const anchorRef = useRef<HTMLDivElement>(null);

  // The card is placed once; close it when the page scrolls or resizes instead of leaving it behind.
  useEffect(() => {
    if (!style) return;
    const close = () => setStyle(null);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [style]);

  const show = () => {
    const rect = anchorRef.current?.getBoundingClientRect();
    if (!rect) return;
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - CARD_WIDTH - 12));
    const openUpward = window.innerHeight - rect.bottom < 180 && rect.top > 180;
    setStyle({
      position: "fixed",
      left,
      width: CARD_WIDTH,
      zIndex: 120,
      ...(openUpward ? { bottom: window.innerHeight - rect.top + 6 } : { top: rect.bottom + 6 }),
    });
  };
  const hide = () => setStyle(null);

  const rows: [string, string | undefined][] = [
    ["Submitted by", g.submitter],
    ["Type", g.type],
    ["Category", g.category],
    ["Location", g.location],
  ];

  return (
    <div ref={anchorRef} tabIndex={0} onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide} className="min-w-0 cursor-default rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-green/30">
      <p className="truncate text-[13.5px] sm:text-[14px] font-semibold text-ink">{g.title || "—"}</p>
      {g.type && <p className="mt-0.5 truncate text-[12px] text-muted">{g.type}</p>}

      {style &&
        typeof document !== "undefined" &&
        createPortal(
          <div style={style} role="tooltip" className="pointer-events-none rounded-xl border border-slate-200/90 bg-white p-3.5 text-left shadow-lg ring-1 ring-black/5 animate-dropdown-in">
            <p className="text-[13.5px] font-semibold leading-snug text-ink break-words">{g.title || "—"}</p>
            <dl className="mt-2.5 flex flex-col gap-1.5">
              {rows
                .filter(([, value]) => value)
                .map(([label, value]) => (
                  <div key={label} className="flex gap-2 text-[12.5px] leading-snug">
                    <dt className="w-[92px] shrink-0 text-muted">{label}</dt>
                    <dd className="min-w-0 break-words text-slate-700">{value}</dd>
                  </div>
                ))}
            </dl>
          </div>,
          document.body,
        )}
    </div>
  );
}
