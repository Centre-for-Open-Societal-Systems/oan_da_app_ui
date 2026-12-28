"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { actionIndexes, focusAfterKey, focusOnOpenFromKey, isDivider, opensOnHover, triggerClick, visibleEntries, type OpenedBy } from "./rowMenuLogic";
import { placeBelowAnchor, useAnchoredPopover } from "./useAnchoredPopover";

export type RowMenuEntry =
  | {
      label: string;
      icon?: ReactNode;
      /** "danger" for a destructive item such as Cancel or Remove. */
      tone?: "default" | "danger";
      /** A link item navigates; otherwise onSelect runs. */
      href?: string;
      onSelect?: () => void;
    }
  | { divider: true };

interface RowMenuProps {
  items: (RowMenuEntry | false | null | undefined)[];
  /** Screen-reader name of the dots, e.g. "Actions for GRV-000001". */
  label: string;
  /** Also open while a mouse rests on the dots. Touch and keyboard always open it with a tap or a key press. */
  openOnHover?: boolean;
}

/** Delay before a hover-opened menu closes once the pointer leaves, so the pointer can move from the dots onto it. */
export const HOVER_CLOSE_DELAY_MS = 150;
/** Height of one item, used to decide whether the menu fits under the dots. */
const ITEM_HEIGHT_PX = 34;
/** The menu's padding and dividers, on top of its items. */
const MENU_CHROME_PX = 16;
const MENU_MIN_WIDTH_PX = 170;


const svg = (children: ReactNode, className = "text-slate-500") => (
  <svg className={cn("h-3.5 w-3.5", className)} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);

/** Icons the row menus share. */
export const MENU_ICONS = {
  view: svg(
    <>
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </>,
  ),
  upload: svg(
    <>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <path d="M17 8l-5-5-5 5" />
      <path d="M12 3v12" />
    </>,
  ),
  calendar: svg(
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M8 3v4M16 3v4M3 10h18" />
    </>,
  ),
  cancel: svg(<path d="M18 6L6 18M6 6l12 12" />, "text-red-500"),
};

const ITEM_CLASS = "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] font-medium transition-colors focus:outline-none";
const TONE_CLASS = {
  default: "text-slate-700 hover:bg-slate-50 hover:text-ink focus:bg-slate-50 focus:text-ink",
  danger: "text-red-600 hover:bg-red-50 focus:bg-red-50",
};


// A table row's actions behind a three-dot button. A click, tap or Enter / Space / ↓ opens it with focus on the first
// item; ↑ / ↓ / Home / End move between items, Escape closes it and returns focus to the dots, Tab closes it.
// With `openOnHover`, a mouse resting on the dots opens it too, and it closes shortly after the mouse leaves.
export function RowMenu({ items: rawItems, label, openOnHover = false }: RowMenuProps) {
  const items = visibleEntries(rawItems);
  const actions = items.filter((e) => !isDivider(e));
  // Each entry's position among the actions (dividers skipped), for the focus list.
  const indexes = actionIndexes(items);
  const [openedBy, setOpenedBy] = useState<OpenedBy | null>(null);
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({});
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLElement | null)[]>([]);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Which item gets focus once the menu has rendered; null leaves focus where it is (a hover-opened menu).
  const focusOnOpen = useRef<"first" | "last" | null>(null);
  const menuId = useId();
  const isOpen = openedBy !== null;

  const cancelClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = null;
  };
  const close = () => {
    cancelClose();
    setOpenedBy(null);
  };
  useEffect(() => cancelClose, []);

  useAnchoredPopover({ open: isOpen, onClose: close, anchorRef: triggerRef, popoverRef: menuRef });

  const menuItems = () => itemRefs.current.slice(0, actions.length).filter((el): el is HTMLElement => !!el);

  useEffect(() => {
    if (!openedBy || !focusOnOpen.current) return;
    const list = itemRefs.current.filter((el): el is HTMLElement => !!el);
    (focusOnOpen.current === "first" ? list[0] : list[list.length - 1])?.focus({ preventScroll: true });
    focusOnOpen.current = null;
  }, [openedBy]);

  if (actions.length === 0) return null;

  const open = (by: OpenedBy, focus: "first" | "last" | null = null) => {
    cancelClose();
    focusOnOpen.current = focus;
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) setMenuStyle(placeBelowAnchor(rect, { estimatedHeight: actions.length * ITEM_HEIGHT_PX + MENU_CHROME_PX, minWidth: MENU_MIN_WIDTH_PX }));
    setOpenedBy(by);
  };

  // Hover applies to a mouse only: a touch "hover" fires right before the tap, which would open and then close it.
  const onPointerEnter = (e: PointerEvent) => {
    if (!opensOnHover(openOnHover, e.pointerType)) return;
    if (isOpen) cancelClose();
    else open("hover");
  };
  const onPointerLeave = (e: PointerEvent) => {
    if (openedBy !== "hover" || e.pointerType !== "mouse") return;
    cancelClose();
    closeTimer.current = setTimeout(() => setOpenedBy(null), HOVER_CLOSE_DELAY_MS);
  };

  // A click on a menu the mouse already opened keeps it open (and stops it closing on mouse leave).
  const onTriggerClick = () => (triggerClick(openedBy) === "close" ? close() : open("click", "first"));

  const onTriggerKeyDown = (e: KeyboardEvent) => {
    const focus = focusOnOpenFromKey(e.key);
    if (!focus) return;
    e.preventDefault();
    open("keyboard", focus);
  };

  const onMenuKeyDown = (e: KeyboardEvent) => {
    const list = menuItems();
    const next = focusAfterKey(e.key, list.indexOf(document.activeElement as HTMLElement), list.length);
    if (next === null) return;
    if (next === "close") return close();
    e.preventDefault();
    list[next]?.focus({ preventScroll: true });
  };

  return (
    <div className="relative inline-flex items-center" onPointerEnter={onPointerEnter} onPointerLeave={onPointerLeave}>
      <button
        ref={triggerRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onTriggerClick();
        }}
        onKeyDown={onTriggerKeyDown}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        aria-label={label}
        title="Actions"
        className={cn(
          "inline-flex h-7 w-7 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 shadow-2xs transition-all duration-150 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-green/30",
          isOpen && "border-brand-green bg-emerald-50 text-brand-green ring-2 ring-brand-green/20",
        )}
      >
        <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="1.75" />
          <circle cx="12" cy="12" r="1.75" />
          <circle cx="19" cy="12" r="1.75" />
        </svg>
      </button>

      {isOpen &&
        createPortal(
          <div
            ref={menuRef}
            id={menuId}
            style={{ ...menuStyle, zIndex: 120 }}
            role="menu"
            tabIndex={-1}
            aria-label={label}
            aria-orientation="vertical"
            onKeyDown={onMenuKeyDown}
            onPointerEnter={(e) => e.pointerType === "mouse" && cancelClose()}
            onPointerLeave={onPointerLeave}
            className="rounded-xl border border-slate-200/90 bg-white p-1 shadow-lg ring-1 ring-black/5 animate-dropdown-in"
          >
            {items.map((entry, i) => {
              if (isDivider(entry)) return <div key={`divider-${i}`} role="separator" className="my-0.5 border-t border-slate-100" />;
              const index = indexes[i];
              const className = cn(ITEM_CLASS, TONE_CLASS[entry.tone ?? "default"]);
              const content = (
                <>
                  {entry.icon}
                  <span>{entry.label}</span>
                </>
              );
              const ref = (el: HTMLElement | null) => {
                itemRefs.current[index] = el;
              };
              const select = () => {
                close();
                entry.onSelect?.();
              };
              return entry.href ? (
                <Link key={entry.label} ref={ref} href={entry.href} role="menuitem" tabIndex={-1} onClick={select} className={className}>
                  {content}
                </Link>
              ) : (
                <button
                  key={entry.label}
                  ref={ref}
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.stopPropagation();
                    select();
                  }}
                  className={className}
                >
                  {content}
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </div>
  );
}
