"use client";

import { useEffect, useRef, type CSSProperties, type RefObject } from "react";

interface AnchoredPopoverOptions {
  /** Whether the popover is showing; the listeners are attached only while it is. */
  open: boolean;
  onClose: () => void;
  /** The trigger. A press inside it is left to the trigger's own click handler. */
  anchorRef: RefObject<HTMLElement | null>;
  /** The portalled popover. Scrolling or pressing inside it keeps it open. */
  popoverRef: RefObject<HTMLElement | null>;
  /** Close on a press outside the anchor and the popover. Default true. */
  closeOnOutsidePress?: boolean;
  /**
   * Close on Escape and move focus back to the anchor. Default true. Turn it off when the component handles Escape
   * itself (e.g. to keep a surrounding modal open, or to close a nested panel first).
   */
  closeOnEscape?: boolean;
}

/**
 * The closing rules of a popover portalled to <body> with fixed positioning: a press outside, Escape, and any outside
 * scroll or a resize (a fixed popover would drift away from its anchor).
 */
export function useAnchoredPopover({ open, onClose, anchorRef, popoverRef, closeOnOutsidePress = true, closeOnEscape = true }: AnchoredPopoverOptions) {
  // The latest onClose, so callers can pass an inline function without re-attaching the listeners on every render.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const close = () => onCloseRef.current();
    const inside = (target: EventTarget | null, ...refs: RefObject<HTMLElement | null>[]) =>
      target instanceof Node && refs.some((ref) => ref.current?.contains(target));

    const onPointerDown = (e: PointerEvent) => {
      if (!inside(e.target, anchorRef, popoverRef)) close();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      close();
      anchorRef.current?.focus({ preventScroll: true });
    };
    const onScroll = (e: Event) => {
      if (!inside(e.target, popoverRef)) close();
    };

    if (closeOnOutsidePress) document.addEventListener("pointerdown", onPointerDown);
    if (closeOnEscape) document.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
    };
  }, [open, anchorRef, popoverRef, closeOnOutsidePress, closeOnEscape]);
}

/** Space kept between a popover and the viewport edge. */
export const VIEWPORT_MARGIN = 12;

interface PlacementOptions {
  /** The popover's expected height: it opens upward when there is less room than this below the anchor. */
  estimatedHeight: number;
  /** Gap between the anchor and the popover. */
  gap?: number;
  /** Edge of the anchor the popover lines up with. */
  align?: "left" | "right";
  minWidth?: number;
}

/** Fixed-position style that puts a popover under its anchor, or above it when the room below is short. */
export function placeBelowAnchor(anchor: DOMRect, { estimatedHeight, gap = 4, align = "right", minWidth }: PlacementOptions): CSSProperties {
  const spaceBelow = window.innerHeight - anchor.bottom;
  const openUpward = spaceBelow < estimatedHeight && anchor.top > spaceBelow;
  return {
    position: "fixed",
    ...(minWidth ? { minWidth } : {}),
    ...(align === "right" ? { right: Math.max(VIEWPORT_MARGIN, window.innerWidth - anchor.right) } : { left: Math.max(VIEWPORT_MARGIN, anchor.left) }),
    ...(openUpward ? { bottom: window.innerHeight - anchor.top + gap } : { top: anchor.bottom + gap }),
  };
}
