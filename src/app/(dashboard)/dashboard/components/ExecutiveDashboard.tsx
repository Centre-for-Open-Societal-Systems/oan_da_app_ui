"use client";

import { useState } from "react";
import Link from "next/link";
import { Card } from "@/components/ui/Card";
import { Banner } from "@/components/ui/Banner";
import { useAreaNames } from "@/features/geo";
import { useAuthStore } from "@/store/useAuthStore";
import { DateRangeDropdown } from "./DateRangeDropdown";
import { KpiTiles, KPI_RANGES } from "./KpiTiles";
import { AreaComparison } from "./AreaComparison";

// Executive (Regional) home: read-only regional roll-up (FSD §2.4), all from the APIs: the KPI tiles, then the Woredas of
// the Executive's own Region side by side (Farmers, Kebeles, Agents, Grievances). The Executive has no write actions in
// Part 1; every card links through to a read view.
export function ExecutiveDashboard() {
  const [range, setRange] = useState("Last 30 days");
  // The Executive's area is a Zone (their /me scope), inside their Region; named from the geo Master Data.
  const region = useAuthStore((s) => s.profile?.scope?.regions?.[0] ?? "");
  const zone = useAuthStore((s) => s.profile?.scope?.zones?.[0] ?? "");
  const zoneName = useAreaNames([zone])[zone] ?? zone;

  return (
    <div className="flex w-full flex-col gap-4">
      {/* Header */}
      <Card className="relative z-50 flex w-full flex-col justify-between gap-4 px-4 py-5 shadow-card md:flex-row md:items-center">
        <h1 className="text-[20px] font-semibold tracking-tight text-ink sm:text-[22px]">{zoneName ? `${zoneName} Zone — Programme Overview` : "Programme Overview"}</h1>
        <DateRangeDropdown ranges={KPI_RANGES} defaultValue="Last 30 days" onChange={setRange} />
      </Card>

      {/* Read-only notice */}
      <Banner tone="info" title="Regional view — read only">Figures roll up from the same kebele records supervisors see. Case actions stay with the woreda.</Banner>

      {/* KPI tiles, each from its own feature API */}
      <KpiTiles range={range} />

      {/* The Woredas of the Executive's Zone side by side; a Woreda picked in the table's filter lists its Kebeles only. */}
      {zone ? (
        <AreaComparison level="woreda" region={region} zone={zone} />
      ) : (
        <Banner tone="info">No Zone on your account yet, so there are no Woredas to compare.</Banner>
      )}

      {/* Quick links */}
      <Card className="p-0 shadow-card">
        <div className="border-b border-line px-5 py-3.5">
          <h2 className="text-[15px] font-semibold text-ink">Go to</h2>
        </div>
        <ul className="grid grid-cols-1 divide-y divide-line-soft sm:grid-cols-2 sm:divide-x sm:divide-y-0">
          {[
            { href: "/agents", title: "Agent registry", detail: "Regional DA roster and coverage" },
            { href: "/farmers", title: "Farmers", detail: "Registered farmer records" },
            // Reports (/admin/reports) is hidden for now; the page still opens by URL.
          ].map((l) => (
            <li key={l.href}>
              <Link href={l.href} className="flex items-center justify-between gap-3 px-5 py-4 transition-colors hover:bg-surface">
                <div>
                  <p className="text-[14px] font-medium text-ink">{l.title}</p>
                  <p className="mt-0.5 text-[12.5px] text-muted">{l.detail}</p>
                </div>
                <svg className="h-4 w-4 shrink-0 text-subtle" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M9 18l6-6-6-6" />
                </svg>
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}