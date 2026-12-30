"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { DEFAULT_LANGUAGE, LANGUAGES, readLanguage, saveLanguage, subscribeLanguage } from "@/lib/language";
import { cn } from "@/lib/utils";
import { FlagIcon } from "./FlagIcon";
import { ChevronDownIcon } from "./headerIcons";

export function LanguageSelector({ className }: { className?: string }) {
  const [isOpen, setIsOpen] = useState(false);
  // The chosen language lives in a cookie; the server render and the first client render show the default.
  const selected = useSyncExternalStore(subscribeLanguage, readLanguage, () => DEFAULT_LANGUAGE);
  const ref = useRef<HTMLDivElement>(null);
  const current = LANGUAGES.find((l) => l.code === selected) ?? LANGUAGES[0];

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setIsOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  return (
    <div className={cn("relative", className)} ref={ref}>
      <button
        type="button"
        onClick={() => setIsOpen((o) => !o)}
        aria-label="Language selector"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        // Styled as the Grievance portal's language box
        className={cn(
          "flex shrink-0 cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-sm font-medium shadow-xs transition-all duration-200 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-green sm:px-3.5",
          isOpen ? "border-brand-green bg-brand-green/5 text-brand-green" : "border-gray-200 bg-white text-gray-700 hover:border-gray-300 hover:bg-gray-50"
        )}
      >
        <FlagIcon flag={current.flag} className="h-3.5 w-5 rounded-xs" />
        <span translate="no" className="hidden text-sm font-medium sm:inline">
          {current.label}
        </span>
        <ChevronDownIcon className={cn("h-4 w-4 shrink-0 text-gray-400 transition-transform duration-200", isOpen && "rotate-180 text-brand-green")} />
      </button>

      <div
        role="listbox"
        aria-label="Language"
        className={cn(
          "absolute right-0 z-50 mt-2 sm:mt-4 w-48 sm:w-56 origin-top rounded-2xl border border-zinc-100 bg-white shadow-[0_8px_30px_rgb(0,0,0,0.12)] transition-all duration-200",
          isOpen ? "translate-y-0 scale-100 opacity-100" : "pointer-events-none -translate-y-2 scale-95 opacity-0",
        )}
      >
        <div className="py-2">
          {LANGUAGES.map((lang) => (
            <button
              key={lang.code}
              type="button"
              role="option"
              aria-selected={selected === lang.code}
              onClick={() => {
                setIsOpen(false);
                if (lang.code === selected) return;
                saveLanguage(lang.code);
                // Every text on screen changes language: load the page again in the new one.
                window.location.reload();
              }}
              className={cn(
                "flex w-full items-center px-4 py-3 sm:px-6 sm:py-4 text-left transition-colors",
                selected === lang.code ? "bg-emerald-50" : "hover:bg-slate-50"
              )}
            >
              <FlagIcon flag={lang.flag} className="mr-3 h-4 w-6 sm:mr-4" />
              <span translate="no" className={cn("flex-1 text-[14px] sm:text-[16px] tracking-wide", selected === lang.code ? "font-semibold text-emerald-700" : "font-medium text-slate-700")}>
                {lang.label}
              </span>
              {selected === lang.code && (
                <svg className="h-5 w-5 sm:h-6 sm:w-6 text-emerald-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M20 6L9 17l-5-5" />
                </svg>
              )}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
