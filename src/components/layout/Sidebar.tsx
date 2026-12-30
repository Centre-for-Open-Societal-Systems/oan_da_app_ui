"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useSidebar } from "@/contexts/SidebarContext";
import { useAuthStore } from "@/store/useAuthStore";
import { cn } from "@/lib/utils";
import { navForRole, ROLE_LABELS, ROLE_SCOPES, type NavItem as NavEntry } from "@/lib/rbac";
import { NavIcon } from "./NavIcon";

interface TooltipState {
  title: string;
  /** Viewport y of the hovered link's vertical centre */
  top: number;
}

interface NavItemProps {
  item: NavEntry;
  active: boolean;
  expanded: boolean;
  onNavigate: () => void;
  onHover: (tooltip: TooltipState | null) => void;
}

// One rail link. On desktop the label collapses with the rail; the mobile drawer is always full width.
// When collapsed, hovering reports the label + position so the parent can float a tooltip beside the rail
// (the rail itself clips overflow, so the tooltip can't live inside the link).
// Part 2 items are rendered disabled so the §2.4 nav shape is complete without dead routes.
function NavItem({ item, active, expanded, onNavigate, onHover }: NavItemProps) {
  const disabled = item.part === 2;
  const label = disabled ? `${item.title} · Part 2 preview` : item.title;
  const className = cn(
    // Sized and coloured as the Grievance portal's sidebar links: 15px, py-3, 16px between icon and label, ink on hover
    "flex items-center gap-4 py-3 rounded-lg text-[15px] transition-all duration-200",
    active ? "bg-brand-green-dark text-white font-semibold shadow-sm" : "text-sidebar-text",
    !active && !disabled && "hover:bg-sidebar-hover hover:text-ink",
    disabled && "cursor-not-allowed opacity-45",
    // Collapsed rail: the icon is centred in the link and the (hidden) label leaves no gap behind it.
    expanded ? "px-4" : "px-4 lg:justify-center lg:gap-0 lg:px-0"
  );
  const content = (
    <>
      <div className="shrink-0"><NavIcon href={item.href} className="h-[22px] w-[22px]" strokeWidth={1.5} /></div>
      <span
        className={cn(
          "flex min-w-0 items-center gap-2 whitespace-nowrap transition-all duration-300 ease-in-out",
          active ? "font-semibold" : "font-medium",
          expanded ? "max-w-[180px] opacity-100 translate-x-0" : "max-w-[180px] opacity-100 translate-x-0 lg:max-w-0 lg:opacity-0 lg:-translate-x-2"
        )}
      >
        <span className="truncate">{item.title}</span>
        {disabled && <span className="shrink-0 rounded bg-ink/10 px-1.5 py-px text-[10px] font-semibold ">Part 2 preview</span>}
      </span>
    </>
  );
  const hoverProps = {
    onMouseEnter: (e: React.MouseEvent<HTMLElement>) => {
      if (expanded) return;
      const rect = e.currentTarget.getBoundingClientRect();
      onHover({ title: label, top: rect.top + rect.height / 2 });
    },
    onMouseLeave: () => onHover(null),
  };

  if (disabled) {
    return (
      <div role="link" aria-disabled="true" aria-label={label} className={className} {...hoverProps}>
        {content}
      </div>
    );
  }
  return (
    <Link
      href={item.href}
      onClick={() => {
        onHover(null);
        onNavigate();
      }}
      className={className}
      aria-label={item.title}
      {...hoverProps}
    >
      {content}
    </Link>
  );
}

function SectionHeader({ title, open, expanded, onToggle }: { title: string; open: boolean; expanded: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      className={cn(
        "group mt-2 flex w-full items-center justify-between rounded-lg px-4 cursor-pointer select-none overflow-hidden whitespace-nowrap hover:bg-sidebar-hover transition-all duration-300 ease-in-out",
        expanded ? "h-8 opacity-100" : "h-8 opacity-100 lg:mt-0 lg:h-0 lg:opacity-0 lg:pointer-events-none"
      )}
      onClick={onToggle}
    >
      <span className="text-[11px] font-semibold text-sidebar-subtext tracking-wider uppercase group-hover:text-ink">{title}</span>
      <svg className={cn("w-4 h-4 text-sidebar-subtext transition-transform group-hover:text-ink", !open && "-rotate-90")} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
      </svg>
    </button>
  );
}

// Appendix D: the signed-in identity + role is shown in the sidebar footer. The role is read-only —
// it comes from the account signed in at /login and drives nav visibility and RBAC-gated actions.
function IdentityFooter({ expanded }: { expanded: boolean }) {
  const { user, role, profile } = useAuthStore();
  const name = user?.name ?? "Tadesse Alemu";
  const initials = name.split(" ").map((p) => p[0]).slice(0, 2).join("");
  return (
    <div className={cn("shrink-0 border-t border-sidebar-line transition-[padding] duration-300", expanded ? "px-5 py-3.5" : "px-5 py-3.5 lg:px-[26px]")}>
      <div className="flex items-center gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-gold text-[13px] font-bold text-brand-green-deep" title={`${name} · ${profile?.roleLabel ?? ROLE_LABELS[role]}`}>{initials}</div>
        <div className={cn("min-w-0 flex-1 overflow-hidden whitespace-nowrap transition-all duration-300", expanded ? "max-w-[190px] opacity-100" : "max-w-[190px] opacity-100 lg:max-w-0 lg:opacity-0")}>
          <p className="truncate text-[13px] font-semibold text-sidebar-text">{name}</p>
          <p className="truncate text-[11px] text-sidebar-subtext">{profile?.scopeLabel ?? ROLE_SCOPES[role]}</p>
        </div>
      </div>
    </div>
  );
}

// Routes without their own nav item, mapped to the item(s) that own them for the active state.
const OWNERS: Record<string, string | string[]> = {
  "/visits": "/farmers",
  "/assignments": "/farmers",
  "/performance/teams": ["/agents", "/my-teams"],
};
// Routes that are a tab of another module's strip (see ModuleStrip) — their parent stays active over their own item.
const TAB_PARENTS: Record<string, string> = {};

export function Sidebar() {
  const { isOpen, isMobileOpen, closeMobile } = useSidebar();
  const pathname = usePathname();
  const role = useAuthStore((s) => s.role);
  const groups = navForRole(role);

  // Collapsed section headers, keyed by group title
  const [closedGroups, setClosedGroups] = useState<Set<string>>(new Set());
  const toggleGroup = (title: string) =>
    setClosedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(title)) next.delete(title);
      else next.add(title);
      return next;
    });

  // Label floated beside the collapsed rail for the link under the cursor
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);

  // A route change (link tap, back button) always dismisses the mobile drawer
  useEffect(() => {
    closeMobile();
  }, [pathname, closeMobile]);

  // The open drawer behaves as a modal dialog, as in the Grievance portal: it takes focus, keeps Tab inside, closes on
  // Escape or when the window widens past lg, and hands focus back to whatever opened it.
  const drawerRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!isMobileOpen) return;
    const trigger = document.activeElement as HTMLElement | null;
    drawerRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeMobile();
        return;
      }
      const drawer = drawerRef.current;
      if (event.key !== "Tab" || !drawer) return;
      const active = document.activeElement;
      // Focus another dialog has taken is left alone.
      if (active !== document.body && !drawer.contains(active)) return;
      const focusable = drawer.querySelectorAll<HTMLElement>("a[href], button:not([disabled])");
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (active === first || active === drawer || active === document.body)) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && (active === last || active === document.body)) {
        event.preventDefault();
        first?.focus();
      }
    };
    const wide = window.matchMedia?.("(min-width: 1024px)");
    const onWiden = (event: MediaQueryListEvent) => {
      if (event.matches) closeMobile();
    };

    document.addEventListener("keydown", onKeyDown);
    wide?.addEventListener("change", onWiden);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      wide?.removeEventListener("change", onWiden);
      if (trigger?.isConnected) trigger.focus();
    };
  }, [isMobileOpen, closeMobile]);

  // Nested routes (/farmers/123, /visits/5/outcome, /agents/daid) keep their parent link active. The longest
  // matching href wins so /farmers/crop-report can't be claimed by a shorter sibling.
  const items = groups.flatMap((g) => g.items);
  const bestMatch = (path: string) =>
    items.filter((item) => path === item.href || path.startsWith(item.href + "/")).sort((a, b) => b.href.length - a.href.length)[0]?.href;
  // Direct match first; fall back to the owning item only when the route has no nav item of its own for this role.
  const ownerEntry = Object.entries(OWNERS).find(([p]) => pathname === p || pathname.startsWith(p + "/"))?.[1];
  const ownerMatch = ownerEntry
    ? (Array.isArray(ownerEntry) ? ownerEntry : [ownerEntry]).map((p) => bestMatch(p)).find(Boolean)
    : undefined;
  // Module tabs always light up their parent module, even when the tab also has its own nav item.
  const tabParent = Object.entries(TAB_PARENTS).find(([p]) => pathname === p || pathname.startsWith(p + "/"))?.[1];
  const activeHref = (tabParent && bestMatch(tabParent)) || bestMatch(pathname) || ownerMatch;

  const navItemProps = { expanded: isOpen, onNavigate: closeMobile, onHover: setTooltip };

  return (
    <>
      {/* Collapsed-rail tooltip. Lives outside the <aside> because it clips overflow and its transform would trap position:fixed. */}
      {!isOpen && tooltip && (
        <div
          role="tooltip"
          className="pointer-events-none fixed left-[88px] z-[90] hidden -translate-y-1/2 items-center lg:flex"
          style={{ top: tooltip.top }}
        >
          <span className="h-0 w-0 border-y-[6px] border-r-[6px] border-y-transparent border-r-brand-green-deep" />
          <span className="whitespace-nowrap rounded-md bg-brand-green-deep px-3 py-1.5 text-[13px] font-medium text-white shadow-lg">
            {tooltip.title}
          </span>
        </div>
      )}

      {/* Backdrop for the mobile drawer */}
      <div
        aria-hidden="true"
        onClick={closeMobile}
        className={cn(
          "fixed inset-0 z-[70] bg-ink/50 backdrop-blur-[1px] transition-opacity duration-300 lg:hidden",
          isMobileOpen ? "opacity-100" : "pointer-events-none opacity-0"
        )}
      />

      {/* 280px, or an 88px rail when collapsed, with Grievance's shadow and no edge line. Below lg it is a drawer of at most
          85% of the screen that acts as a modal dialog while open, and is invisible (out of the Tab order) while closed. */}
      <aside
        ref={drawerRef}
        tabIndex={isMobileOpen ? -1 : undefined}
        role={isMobileOpen ? "dialog" : undefined}
        aria-modal={isMobileOpen ? true : undefined}
        aria-label={isMobileOpen ? "Menu" : undefined}
        className={cn(
          "fixed inset-y-0 left-0 z-[80] flex h-full w-[280px] max-w-[85vw] shrink-0 flex-col bg-sidebar text-sidebar-text shadow-xl outline-none duration-300 ease-in-out",
          "lg:static lg:max-w-none lg:translate-x-0",
          // Opening shows it at once (so it can take focus); closing keeps it visible until the slide-out ends.
          isMobileOpen ? "translate-x-0 transition-[transform,width]" : "max-lg:invisible -translate-x-full transition-[transform,width,visibility]",
          isOpen ? "lg:w-[280px]" : "lg:w-[88px]"
        )}
      >
        {/* Brand Header */}
        {/* The brand band stays white so the logo keeps its own colours; logo 36px tall with a line under it, as in the Grievance portal. */}
        <div className={cn("relative flex items-center justify-center gap-3 shrink-0 border-b border-line bg-white text-ink h-16 transition-[padding] duration-300 ease-in-out", isOpen ? "px-6" : "px-6 lg:px-4")}>
          <Image src="/images/ethiopian-arti-logo.png" alt="Ethiopian ARTI" width={720} height={142} preload className={cn("h-9 w-auto max-w-full object-contain", !isOpen && "lg:hidden")} />
          {/* Collapsed rail: only the emblem. */}
          <Image src="/images/arti-emblem.png" alt="Ethiopian ARTI" width={145} height={127} className={cn("hidden h-9 w-auto max-w-full object-contain", !isOpen && "lg:block")} />
          {/* Close (mobile drawer only) */}
          <button
            type="button"
            onClick={closeMobile}
            aria-label="Close menu"
            className="absolute right-3 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-brand-wash hover:text-ink lg:hidden"
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        {/* Navigation — 6 collapsible groups (§2.4), filtered by role */}
        {/* On the collapsed rail the scrollbar is hidden: its 6px would narrow the links from the right and push the icons off-centre. */}
        <nav
          onScroll={() => setTooltip(null)}
          className={cn("flex flex-1 flex-col gap-2 overflow-y-auto overflow-x-hidden px-4 py-3 sidebar-scrollbar", !isOpen && "lg:[scrollbar-width:none]! lg:[&::-webkit-scrollbar]:hidden")}
        >
          {groups.map((group) => {
            const open = !closedGroups.has(group.title);
            return (
              <div key={group.title || "top"} className="flex flex-col">
                {group.title && <SectionHeader title={group.title} open={open} expanded={isOpen} onToggle={() => toggleGroup(group.title)} />}
                {(open || !isOpen) && (
                  <div className="flex flex-col gap-2">
                    {group.items.map((item) => (
                      <NavItem key={item.href} item={item} active={item.href === activeHref} {...navItemProps} />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        <IdentityFooter expanded={isOpen} />
      </aside>
    </>
  );
}
