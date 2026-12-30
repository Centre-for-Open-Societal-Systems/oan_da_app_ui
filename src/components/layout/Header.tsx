"use client";

import { useState, useEffect, type ReactNode } from "react";
import { useSidebar } from "@/contexts/SidebarContext";
import { UserProfile } from "@/components/layout/UserProfile";
import type { PasswordChangeApi } from "@/components/layout/ChangePasswordModal";
import { LanguageSelector } from "@/components/layout/LanguageSelector";
import { SearchModal, type SearchFn } from "@/components/layout/SearchModal";
import { SERVICE_NAME } from "@/lib/rbac";
import { MenuIcon } from "./headerIcons";

interface HeaderProps {
  /** The notification bell; it talks to the backend, so the layout passes it in (components never import features). */
  notifications?: ReactNode;
  /** Global search's farmer, agent and kebele lookups; the layout passes them in for the same reason. */
  searchFarmers?: SearchFn;
  searchAgents?: SearchFn;
  searchKebeles?: SearchFn;
  /** The profile menu's "Change password" calls; passed in for the same reason. */
  passwordChange?: PasswordChangeApi;
}

export function Header({ notifications, searchFarmers, searchAgents, searchKebeles, passwordChange }: HeaderProps) {
  const { toggle, isOpen, toggleMobile } = useSidebar();
  const [isSearchOpen, setIsSearchOpen] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setIsSearchOpen(true);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleToggleSidebar = () => {
    if (typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches) {
      toggle();
    } else {
      toggleMobile();
    }
  };

  return (
    <header className="relative z-[60] flex h-16 items-center justify-between gap-2 bg-white px-3 shadow-md sm:px-6">
      {/* Left section: Hamburger + Page Title */}
      <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-4">
        <button
          type="button"
          // Below lg the sidebar is an off-canvas drawer; on desktop the button collapses the rail
          onClick={handleToggleSidebar}
          aria-label={isOpen ? "Collapse sidebar" : "Expand sidebar"}
          aria-expanded={isOpen}
          className="-ml-1.5 shrink-0 rounded-lg p-1.5 text-slate-800 transition-all duration-300 hover:bg-brand-green-dark hover:text-white focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-green"
        >
          <MenuIcon className="h-6 w-6" strokeWidth={2.5} />
        </button>
        {/* The service's name on every page, styled as the Grievance portal's header title; each page names itself in
            its own heading. On narrow screens it takes up to two lines beside the bell, language and profile. */}
        <h2 title={SERVICE_NAME} className="line-clamp-2 min-w-0 text-base font-bold leading-tight tracking-tight text-ink-slate sm:text-lg xl:text-[22px]">
          {SERVICE_NAME}
        </h2>
      </div>

      {/* Right section — responsive across mobile, tablet, laptop, and desktop */}
      <div className="flex shrink-0 items-center gap-2 sm:gap-5">
        {/* Search box from 85rem (1360px); below that, the search icon, so the title keeps its full 22px at xl as in the Grievance portal */}
        <button
          type="button"
          aria-label="Search portal"
          className="relative hidden cursor-text min-[85rem]:block min-[85rem]:w-56 2xl:w-72"
          onClick={() => setIsSearchOpen(true)}
        >
          <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
            <svg className="h-4 w-4 text-subtle" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
          </div>
          <span className="block w-full rounded-lg border border-transparent bg-slate-100 py-2 pl-9 pr-3 text-left text-sm text-slate-500">Search portal...</span>
        </button>
        
        {/* Search icon (below 85rem), a plain icon like the bell beside it */}
        <button
          type="button"
          onClick={() => setIsSearchOpen(true)}
          aria-label="Search portal"
          className="rounded text-slate-500 transition-colors hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-green-dark/40 min-[85rem]:hidden"
        >
          <svg className="h-[22px] w-[22px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
        </button>

        <SearchModal isOpen={isSearchOpen} onClose={() => setIsSearchOpen(false)} searchFarmers={searchFarmers} searchAgents={searchAgents} searchKebeles={searchKebeles} />

        {/* Notifications */}
        {notifications}

        {/* Vertical divider */}
        <div className="mx-1 hidden h-7 w-px bg-gray-200 sm:block" />

        {/* Language selector */}
        <LanguageSelector />

        {/* User Profile */}
        <UserProfile passwordChange={passwordChange} />
      </div>
    </header>
  );
}
