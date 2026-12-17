"use client";

import { useState } from "react";
import { Card } from "@/components/ui/Card";
import { useAreaNames } from "@/features/geo";
import { useAuthStore } from "@/store/useAuthStore";
import { DateRangeDropdown } from "./DateRangeDropdown";
import { KpiTiles } from "./KpiTiles";
import { AreaComparison } from "./AreaComparison";

// The ranges the KPI tiles can be asked for; a custom range needs a date picker the header does not have yet.
const RANGES = ["Last 7 days", "Last 30 days", "Last 90 days", "This quarter", "This year"] as const;
const DEFAULT_RANGE = "Last 30 days";

// Supervisor home: KPI tiles, then the Kebeles of their own Woreda side by side (Farmers, Agents, Grievances), each
// from its own feature API. GET /dashboard/summary is not read here: the Woreda comes from the Supervisor's /me scope
// and its name from the geo Master Data.
// Role home varies, FSD §2.4 / §3.9.
export function SupervisorDashboard() {
  const [range, setRange] = useState<string>(DEFAULT_RANGE);

  // The Supervisor's Woreda, from their /me scope.
  const woredaCode = useAuthStore((s) => s.profile?.scope?.woredas?.[0] ?? "");
  // Display names are a nicety: without the geo Master Data the screen falls back to the code.
  const areaNames = useAreaNames([woredaCode]);
  const woredaName = areaNames[woredaCode] ?? woredaCode;

  return (
    <div className="flex w-full flex-col gap-4">
      {/* Header, as on the Admin and Executive dashboards: the title, then the date range. */}
      <Card className="relative z-50 flex w-full flex-col justify-between gap-4 px-4 py-5 shadow-card md:flex-row md:items-center">
        <div>
          <h1 className="text-[20px] font-semibold tracking-tight text-ink sm:text-[22px]">{woredaName ? `${woredaName} Woreda — Programme Overview` : "Programme Overview"}</h1>
          <p className="mt-1.5 text-[14px] text-ink-soft">Kebele-level performance across your woreda</p>
        </div>
        <DateRangeDropdown ranges={RANGES} defaultValue={DEFAULT_RANGE} onChange={setRange} />
      </Card>

      {/* Live strip */}
      <div role="status" className="flex items-center gap-2.5 rounded-lg border border-brand-border bg-brand-mint px-4 py-2.5 text-[13px] text-ink-soft">
        <span className="h-2 w-2 shrink-0 rounded-full bg-brand-green" aria-hidden="true" />
        <p>
          <span className="font-semibold text-ink">Live:</span> Programme health metrics are updated in real-time from field agent submissions across all kebeles in {woredaName || "your woreda"}.
        </p>
      </div>

      {/* KPI tiles, each from its own feature API */}
      <KpiTiles range={range} />

      {/* The Kebeles of the Supervisor's Woreda side by side: counts from the APIs. */}
      {woredaCode && <AreaComparison level="kebele" woreda={woredaCode} woredaName={woredaName} />}
    </div>
  );
}
