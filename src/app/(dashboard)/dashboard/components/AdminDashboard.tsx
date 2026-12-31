"use client";

import { useState } from "react";
import { Card } from "@/components/ui/Card";
import { DateRangeDropdown } from "./DateRangeDropdown";
import { KpiTiles, KPI_RANGES } from "./KpiTiles";
import { AreaComparison } from "./AreaComparison";

// OAN / ATI Administrator home: registry KPIs, and the Woredas of a picked Region side by side (all from the APIs).
export function AdminDashboard() {
  const [range, setRange] = useState("Last 30 days");
  return (
    <div className="flex w-full flex-col gap-4">
      <Card className="relative z-50 flex w-full flex-col justify-between gap-4 px-4 py-5 shadow-card md:flex-row md:items-center">
        <div>
          <h1 className="text-[20px] font-semibold tracking-tight text-ink sm:text-[22px]">Dashboard</h1>
          <p className="hidden mt-1.5 text-[14px] text-ink-soft">National registry overview · all regions</p>
        </div>
        <DateRangeDropdown ranges={KPI_RANGES} defaultValue="Last 30 days" onChange={setRange} />
      </Card>

      <KpiTiles range={range} />

      <AreaComparison level="woreda" />
    </div>
  );
}
