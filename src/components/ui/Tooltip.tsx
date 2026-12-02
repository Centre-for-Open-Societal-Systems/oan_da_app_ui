"use client";

import { useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { VIEWPORT_MARGIN, placeBelowAnchor, useAnchoredPopover } from "./useAnchoredPopover";

interface TooltipProps {
  content: ReactNode;
  children: ReactNode;
  className?: string;
  /**
   * "dark" (default): a short dark hint centred above the trigger. "card": a white card under the trigger (above it
   * when there is no room), left-aligned, for a few lines of detail such as a row's full text.
   */
  variant?: "dark" | "card";
  /** Width of the card variant. */
  cardWidth?: number;
}

/** Arrow and gap between a dark tooltip and its trigger. */
const DARK_OFFSET_PX = 8;
const CARD_GAP_PX = 6;
/** Room a card needs under its trigger before it opens upward instead. */
const CARD_ESTIMATED_HEIGHT_PX = 180;
const DEFAULT_CARD_WIDTH_PX = 320;

// Hover/focus tooltip rendered through a portal with fixed positioning, so it isn't clipped by overflow-x-auto tables
// or scroll containers. It closes on Escape and when the page scrolls or resizes.
export function Tooltip({ content, children, className, variant = "dark", cardWidth = DEFAULT_CARD_WIDTH_PX }: TooltipProps) {
  const [style, setStyle] = useState<CSSProperties | null>(null);
  const anchorRef = useRef<HTMLSpanElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const hide = () => setStyle(null);

  useAnchoredPopover({ open: style !== null, onClose: hide, anchorRef, popoverRef, closeOnOutsidePress: false });

  const show = () => {
    const r = anchorRef.current?.getBoundingClientRect();
    if (!r) return;
    if (variant === "dark") return setStyle({ top: r.top - DARK_OFFSET_PX, left: r.left + r.width / 2 });
    const placed = placeBelowAnchor(r, { estimatedHeight: CARD_ESTIMATED_HEIGHT_PX, gap: CARD_GAP_PX, align: "left" });
    setStyle({ ...placed, left: Math.max(VIEWPORT_MARGIN, Math.min(r.left, window.innerWidth - cardWidth - VIEWPORT_MARGIN)), width: cardWidth });
  };

  return (
    <>
      <span
        ref={anchorRef}
        className={cn(variant === "dark" ? "inline-flex" : "block min-w-0 cursor-default rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-green/30", className)}
        tabIndex={0}
        aria-describedby={style ? id : undefined}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
      >
        {children}
      </span>
      {style &&
        createPortal(
          variant === "dark" ? (
            <div ref={popoverRef} id={id} role="tooltip" style={style} className="pointer-events-none fixed z-[130] flex -translate-x-1/2 -translate-y-full flex-col items-center">
              <div className="max-w-[260px] rounded-md bg-ink px-3 py-2 text-left text-[12.5px] leading-snug text-white shadow-lg">{content}</div>
              <span className="h-0 w-0 border-x-[6px] border-t-[6px] border-x-transparent border-t-ink" />
            </div>
          ) : (
            <div
              ref={popoverRef}
              id={id}
              role="tooltip"
              style={{ ...style, zIndex: 130 }}
              className="pointer-events-none rounded-xl border border-slate-200/90 bg-white p-3.5 text-left shadow-lg ring-1 ring-black/5 animate-dropdown-in"
            >
              {content}
            </div>
          ),
          document.body,
        )}
    </>
  );
}
