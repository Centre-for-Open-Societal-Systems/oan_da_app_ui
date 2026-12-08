"use client";

import { useState } from "react";
import { PageHeader } from "@/components/ui/PageHeader";
import { useAreaNames } from "@/features/geo";
import { useTeamKebeles } from "@/features/dashboard";
import { DateRangeDropdown } from "./DateRangeDropdown";
import { KebeleBreakdown } from "./KebeleBreakdown";
import { KpiTiles } from "./KpiTiles";

// Ranges the KPI tiles can be asked for; a custom range needs a date picker the header does not have yet.
const RANGES = ["Last 7 days", "Last 30 days", "Last 90 days", "This quarter", "This year"] as const;
const DEFAULT_RANGE = "Last 30 days";

// Supervisor home: the KPI tiles, and the kebeles of their own Woreda with each kebele's linked farmers and agents
// from My Teams (GET /agents/my-team: the DAs of their Woreda in the DA Hierarchy; no DA Registry call). The kebeles
// come from the geo Master Data of that Woreda. Role home varies, FSD §2.4 / §3.9.
export function SupervisorDashboard() {
  const [range, setRange] = useState<string>(DEFAULT_RANGE);
  const { rows, loading, error, woredas, woredaNames } = useTeamKebeles();

  // A Supervisor has one Woreda: the one My Teams names for them.
  const woredaCode = woredas[0] ?? "";
  // Display names are a nicety: without them the screen falls back to the codes.
  const areaNames = useAreaNames([woredaCode]);
  const woredaName = woredaNames[woredaCode] ?? areaNames[woredaCode] ?? woredaCode;
  const woredaTitle = woredaName ? `${woredaName} Woreda` : "Your Woreda";
  const description = rows.length > 0 ? `Kebele-level performance across ${rows.length} kebeles` : "Kebele-level performance across your woreda";

  return (
    <div className="flex w-full flex-col gap-4">
      <PageHeader
        hiddenTitle={woredaName ? `${woredaName} programme health` : "Programme health"}
        description={description}
        actions={<DateRangeDropdown ranges={RANGES} defaultValue={DEFAULT_RANGE} onChange={setRange} />}
      />

      {/* Live strip */}
      <div role="status" className="flex items-center gap-2.5 rounded-lg border border-brand-border bg-brand-mint px-4 py-2.5 text-[13px] text-ink-soft">
        <span className="h-2 w-2 shrink-0 rounded-full bg-brand-green" aria-hidden="true" />
        <p>
          <span className="font-semibold text-ink">Live:</span> Programme health metrics are updated in real-time from field agent submissions across all kebeles in {woredaName || "your woreda"}.
        </p>
      </div>

      {/* KPI tiles, each from its own feature API */}
      <KpiTiles range={range} />

      <KebeleBreakdown title={`Kebele breakdown - ${woredaTitle}`} rows={rows} loading={loading} error={error} />
    </div>
  );
}
