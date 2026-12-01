"use client";

import { useState } from "react";
import Link from "next/link";
import type { Farmer } from "@/features/farmers";
import { PlanVisitModal } from "@/features/farmers";
import { ConsentWithdrawalModal } from "@/features/farmers";
import { RaiseGrievanceModal } from "@/features/grievances";
import { cn } from "@/lib/utils";

type Secondary = "consent" | "grievance";

const Icon = ({ d, className = "h-4 w-4" }: { d: string; className?: string }) => (
  <svg className={cn("shrink-0", className)} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);

const ICONS = {
  calendar: "M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V6a2 2 0 012-2zM12 14v4M10 16h4",
  services: "M20 7H4a2 2 0 00-2 2v10a2 2 0 002 2h16a2 2 0 002-2V9a2 2 0 00-2-2zM16 7V5a2 2 0 00-2-2h-4a2 2 0 00-2 2v2M2 13h20",
  grievance: "M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0zM12 9v4M12 17h.01",
  consent: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10zM9 12l2 2 4-4",
  arrow: "M5 12h14M13 6l6 6-6 6",
};

export function ProfileActionStrip({ farmer }: { farmer: Farmer }) {
  const [openModal, setOpenModal] = useState<Secondary | "visit" | null>(null);
  const close = () => setOpenModal(null);

  const ALL_ACTIONS: {
    key: Secondary | "services" | "visit";
    label: string;
    hint: string;
    icon: string;
    href?: string;
    /** Shown but not clickable for now. */
    disabled?: boolean;
  }[] = [
    { key: "visit", label: "Plan visit", hint: "Schedule a field visit", icon: ICONS.calendar },
    { key: "services", label: "Services", hint: "Credit & marketplace", icon: ICONS.services, href: `/farmers/${farmer.internalId ?? farmer.id}/services`, disabled: true },
    { key: "grievance", label: "Raise grievance", hint: "Via Grievance Service", icon: ICONS.grievance },
    { key: "consent", label: "Consent", hint: "View or withdraw", icon: ICONS.consent, disabled: true },
  ];

  return (
    <>
      <div className="grid grid-cols-1 border-t border-line bg-surface-alt sm:grid-cols-2 xl:grid-cols-4">
        {ALL_ACTIONS.map((a, index) => {
          const isLast = index === ALL_ACTIONS.length - 1;
          const isVisit = a.key === "visit";
          const active = openModal === a.key;

          // Four actions: 2×2 on small screens, one row on wide ones.
          const itemBorderClasses = cn(
            !isLast && "border-b border-line",
            index >= 2 && "sm:border-b-0",
            index % 2 === 0 && "sm:border-r",
            "xl:border-b-0",
            !isLast && "xl:border-r xl:border-line",
            isLast && "xl:border-r-0",
          );

          const inner = (
            <>
              <span
                className={cn(
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-transform group-hover:scale-110",
                  isVisit && active ? "bg-white/20" : "bg-brand-tint text-brand-green",
                )}
              >
                <Icon d={a.icon} className="h-[18px] w-[18px]" />
              </span>
              <span className="flex min-w-0 flex-1 flex-col leading-tight">
                <span className={cn("text-[13.5px] font-semibold", isVisit && active ? "text-white" : "text-ink")}>
                  {a.label}
                </span>
                <span className={cn("text-[11.5px] truncate", isVisit && active ? "text-white/75" : "text-muted")}>
                  {a.hint}
                </span>
              </span>
              <Icon
                d={ICONS.arrow}
                className={cn(
                  "h-4 w-4 shrink-0 transition-all group-hover:translate-x-0.5",
                  isVisit && active ? "text-white/70" : "text-slate-300 group-hover:text-brand-green",
                )}
              />
            </>
          );

          // Services (Credit & marketplace) and Consent are not clickable for now.
          if (a.disabled) {
            return (
              <div key={a.key} aria-disabled="true" title="Coming soon" className={cn("flex cursor-not-allowed items-center gap-3 px-4 py-3 text-left opacity-50", itemBorderClasses)}>
                {inner}
              </div>
            );
          }

          if (a.href) {
            return (
              <Link
                key={a.key}
                href={a.href}
                className={cn(
                  "group flex items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-brand-wash",
                  itemBorderClasses,
                )}
              >
                {inner}
              </Link>
            );
          }

          return (
            <button
              key={a.key}
              type="button"
              aria-pressed={active}
              onClick={() => setOpenModal(a.key === "services" ? null : a.key)}
              className={cn(
                "group flex items-center gap-3 px-4 py-3 text-left transition-colors",
                itemBorderClasses,
                isVisit && active
                  ? "bg-gradient-to-r from-brand-green-bright to-brand-green text-white"
                  : active
                    ? "bg-brand-wash"
                    : "hover:bg-brand-wash",
              )}
            >
              {inner}
            </button>
          );
        })}
      </div>

      {openModal === "visit" && <PlanVisitModal farmer={farmer} lockFarmers isOpen onClose={close} />}
      {openModal === "consent" && <ConsentWithdrawalModal farmer={farmer} isOpen onClose={close} />}
      {openModal === "grievance" && <RaiseGrievanceModal isOpen onClose={close} farmerId={farmer.regId ?? farmer.id} farmerName={farmer.name} />}
    </>
  );
}
