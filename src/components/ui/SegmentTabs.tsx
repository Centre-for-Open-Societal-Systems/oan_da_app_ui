"use client";

import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { tabClass } from "./PageTabs";
import { useAnchoredPopover } from "./useAnchoredPopover";

export interface SegmentTab<K extends string> {
  key: K;
  label: string;
  count?: number;
  icon?: ReactNode;
}

// In-page state tabs (no routing). Same look as PageTabs so hub link-tabs and local tabs read alike.
// Page-level tabs go in PageHeader's `tabBar`; `actions` sits at the right end of the bar (e.g. an "Add" button for the whole card).
// `more` adds a last tab that opens a menu of further tabs; while one of them is active the tab shows its label.
// `readOnly` shows where the user is (a step-by-step form moved by its own buttons) without letting a click change it.
export function SegmentTabs<K extends string>({ tabs, active, onChange, className, actions, label, more, readOnly }: { tabs: SegmentTab<K>[]; active: K; onChange: (key: K) => void; className?: string; actions?: ReactNode; label?: string; more?: SegmentTab<K>[]; readOnly?: boolean }) {
  return (
    <div className={cn("flex w-full items-center justify-between rounded-t-xl border border-line bg-white shadow-card overflow-hidden", className)}>
      <div role="tablist" aria-label={label} className="flex min-w-0 flex-1 items-center overflow-x-auto no-scrollbar scroll-smooth">
        {tabs.map((tab) => {
          const isActive = tab.key === active;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-disabled={readOnly || undefined}
              tabIndex={readOnly && !isActive ? -1 : undefined}
              onClick={readOnly ? undefined : () => onChange(tab.key)}
              className={cn(tabClass(isActive), "select-none transition-all duration-200", readOnly ? "cursor-default hover:bg-transparent hover:text-ink-soft" : "cursor-pointer", readOnly && isActive && "hover:bg-brand-wash hover:text-brand-green")}
            >
              {tab.icon && (
                <span className={cn("shrink-0 transition-colors", isActive ? "text-brand-green" : "text-muted")}>
                  {tab.icon}
                </span>
              )}
              <span>{tab.label}</span>
              {tab.count !== undefined && (
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[11px] font-bold tracking-tight transition-all",
                    isActive
                      ? "bg-brand-green text-white shadow-2xs"
                      : tab.count === 0
                        ? "bg-emerald-50 text-emerald-700 border border-emerald-200/80"
                        : "bg-slate-100 border border-slate-200/80 text-slate-600"
                  )}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
        {more && more.length > 0 && <MoreTab tabs={more} active={active} onChange={onChange} />}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2 py-2 pr-4">{actions}</div>}
    </div>
  );
}

function MoreTab<K extends string>({ tabs, active, onChange }: { tabs: SegmentTab<K>[]; active: K; onChange: (key: K) => void }) {
  const [open, setOpen] = useState(false);
  const [style, setStyle] = useState<CSSProperties>({});
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);
  const selected = tabs.find((t) => t.key === active);

  // The menu is fixed to the viewport, so a scroll or resize would leave it behind: it closes instead.
  useAnchoredPopover({ open, onClose: () => setOpen(false), anchorRef: buttonRef, popoverRef: menuRef });

  const toggle = () => {
    if (open) return setOpen(false);
    const rect = buttonRef.current?.getBoundingClientRect();
    if (rect) {
      const menuWidth = 150;
      const left = Math.max(12, Math.min(rect.left, window.innerWidth - menuWidth - 12));
      setStyle({ top: rect.bottom + 4, left, minWidth: Math.max(rect.width, 140) });
    }
    setOpen(true);
  };

  return (
    <>
      <button ref={buttonRef} type="button" role="tab" aria-selected={!!selected} aria-haspopup="menu" aria-expanded={open} onClick={toggle} className={tabClass(!!selected)}>
        {selected?.label ?? "More"}
        <svg className={cn("h-4 w-4 transition-transform", open && "rotate-180")} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M19 9l-7 7-7-7" />
        </svg>
      </button>
      {open &&
        createPortal(
          <ul ref={menuRef} role="menu" style={style} className="fixed z-[110] animate-dropdown-in overflow-hidden rounded-lg border border-line bg-white py-0.5 text-[14px] shadow-[0_12px_40px_-12px_rgba(0,0,0,0.25)]">
            {tabs.map((tab) => (
              <li key={tab.key} role="none">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onChange(tab.key);
                    setOpen(false);
                  }}
                  className={cn("block w-full whitespace-nowrap px-4 py-3 text-left text-slate-700 hover:bg-surface", tab.key === active && "bg-brand-mint font-medium text-brand-green")}
                >
                  {tab.label}
                </button>
              </li>
            ))}
          </ul>,
          document.body,
        )}
    </>
  );
}
