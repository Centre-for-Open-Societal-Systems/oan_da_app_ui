"use client";

import { useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/Card";
import { ErrorAlert } from "@/components/ui/ErrorAlert";
import { useAreaNames, areaName } from "@/features/geo";
import { fetchWoredaHealth, formatDate, rangeFor, type WoredaProgrammeHealth } from "@/features/dashboard";
import { useAuthStore } from "@/store/useAuthStore";
import { DateRangeDropdown } from "./DateRangeDropdown";
import { KpiTiles } from "./KpiTiles";
import { AreaComparison, type KebeleExtra } from "./AreaComparison";

// Ranges the summary API can be asked for; a custom range needs a date picker the header does not have yet.
const RANGES = ["Last 7 days", "Last 30 days", "Last 90 days", "This quarter", "This year"] as const;
const DEFAULT_RANGE = "Last 30 days";

/** What a request answered, tagged with the request it was for so a stale answer is never shown as current. */
interface Answer<T> {
  key: string;
  data: T | null;
  error: string | null;
}

const message = (err: unknown) => (err instanceof Error ? err.message : "Please try again in a moment.");

/** Each Kebele's status from the summary API, by Kebele code, for the Kebele comparison table. */
function kebeleExtras(health: WoredaProgrammeHealth | null): Record<string, KebeleExtra> {
  return Object.fromEntries((health?.kebeles ?? []).map((k) => [k.code, { name: k.name || areaName(k.code), status: k.status }]));
}

// Supervisor home: KPI tiles, then the Kebeles of their own Woreda side by side (Farmers, Agents, Grievances from the
// APIs, with each Kebele's status from GET /dashboard/summary).
// Role home varies, FSD §2.4 / §3.9.
export function SupervisorDashboard() {
  const [range, setRange] = useState<string>(DEFAULT_RANGE);
  // The last answer of each source; the screen keeps showing it while a newer request loads.
  const [healthAnswer, setHealthAnswer] = useState<Answer<WoredaProgrammeHealth> | null>(null);

  // The Supervisor's Woreda, from their /me scope: the summary API needs it named.
  const scopeWoreda = useAuthStore((s) => s.profile?.scope?.woredas?.[0] ?? "");
  useEffect(() => {
    const dates = rangeFor(range);
    if (!dates || !scopeWoreda) return;
    // A slower answer for a range the Supervisor has already moved away from must not overwrite the newer one.
    let current = true;
    fetchWoredaHealth(dates, { woreda: scopeWoreda })
      .then((data) => current && setHealthAnswer({ key: range, data, error: null }))
      .catch((err: unknown) => current && setHealthAnswer((prev) => ({ key: range, data: prev?.data ?? null, error: message(err) })));
    return () => {
      current = false;
    };
  }, [range, scopeWoreda]);

  const health = healthAnswer?.data ?? null;
  const healthError = healthAnswer?.key === range ? healthAnswer.error : null;

  // The Woreda: the summary's, else the one on the Supervisor's /me scope.
  const woredaCode = health?.code ?? scopeWoreda;
  // Display names are a nicety: without the geo Master Data the screen falls back to the codes.
  const areaNames = useAreaNames([woredaCode]);
  const woredaName = health?.name && health.name !== health.code ? health.name : areaNames[woredaCode] ?? woredaCode;

  const extra = useMemo(() => kebeleExtras(health), [health]);
  const kebeleCount = health?.kebeles.length ?? 0;
  const updated = formatDate(health?.updatedAt ?? null);
  const description =
    kebeleCount > 0
      ? `Kebele-level performance across ${kebeleCount} kebeles${updated ? ` · updated ${updated}` : ""}`
      : "Kebele-level performance across your woreda";

  return (
    <div className="flex w-full flex-col gap-4">
      {/* Header, as on the Admin and Executive dashboards: the title, then the date range. */}
      <Card className="relative z-50 flex w-full flex-col justify-between gap-4 px-4 py-5 shadow-card md:flex-row md:items-center">
        <div>
          <h1 className="text-[20px] font-semibold tracking-tight text-ink sm:text-[22px]">{woredaName ? `${woredaName} Woreda — Programme Overview` : "Programme Overview"}</h1>
          <p className="mt-1.5 text-[14px] text-ink-soft">{description}</p>
        </div>
        <DateRangeDropdown ranges={RANGES} defaultValue={DEFAULT_RANGE} onChange={setRange} />
      </Card>

      {healthError && <ErrorAlert message={`Could not load programme health: ${healthError}`} />}

      {/* Live strip */}
      <div role="status" className="flex items-center gap-2.5 rounded-lg border border-brand-border bg-brand-mint px-4 py-2.5 text-[13px] text-ink-soft">
        <span className="h-2 w-2 shrink-0 rounded-full bg-brand-green" aria-hidden="true" />
        <p>
          <span className="font-semibold text-ink">Live:</span> Programme health metrics are updated in real-time from field agent submissions across all kebeles in {woredaName || "your woreda"}.
        </p>
      </div>

      {/* KPI tiles, each from its own feature API */}
      <KpiTiles range={range} />

      {/* The Kebeles of the Supervisor's Woreda side by side: counts from the APIs, with each Kebele's status. */}
      {woredaCode && <AreaComparison level="kebele" woreda={woredaCode} woredaName={woredaName} extra={extra} />}
    </div>
  );
}