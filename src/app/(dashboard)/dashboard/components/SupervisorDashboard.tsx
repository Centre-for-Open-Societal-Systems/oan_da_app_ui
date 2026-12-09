"use client";

import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "@/components/ui/PageHeader";
import { ErrorAlert } from "@/components/ui/ErrorAlert";
import { fetchCoverage, type CoverageResponse } from "@/features/assignments";
import { useAreaNames } from "@/features/geo";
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

/**
 * Each Kebele's programme health (summary API: visit %, last sync, status) joined with its coverage (assignments API),
 * by Kebele code, for the Kebele comparison table.
 */
function kebeleExtras(health: WoredaProgrammeHealth | null, coverage: CoverageResponse | null): Record<string, KebeleExtra> {
  const out: Record<string, KebeleExtra> = {};
  for (const c of coverage?.kebeles ?? []) out[c.kebele] = { name: c.kebele_name || c.kebele, health: null, coverage: c.coverage };
  for (const k of health?.kebeles ?? []) {
    out[k.code] = { name: k.name || out[k.code]?.name || k.code, health: { visitPct: k.visitPct, lastSync: k.lastSync, status: k.status }, coverage: out[k.code]?.coverage ?? null };
  }
  return out;
}

// Supervisor home: KPI tiles, then the Kebeles of their own Woreda side by side (Farmers, Agents, Grievances from the
// APIs, with visit %, last sync and status from GET /dashboard/summary and coverage from GET /assignments/coverage).
// Role home varies, FSD §2.4 / §3.9.
export function SupervisorDashboard() {
  const [range, setRange] = useState<string>(DEFAULT_RANGE);
  // The last answer of each source; the screen keeps showing it while a newer request loads.
  const [healthAnswer, setHealthAnswer] = useState<Answer<WoredaProgrammeHealth> | null>(null);
  const [coverageAnswer, setCoverageAnswer] = useState<Answer<CoverageResponse> | null>(null);

  // A Supervisor has exactly one woreda, so none is named: the backend takes it from the token.
  useEffect(() => {
    const dates = rangeFor(range);
    if (!dates) return;
    // A slower answer for a range the Supervisor has already moved away from must not overwrite the newer one.
    let current = true;
    fetchWoredaHealth(dates, {})
      .then((data) => current && setHealthAnswer({ key: range, data, error: null }))
      .catch((err: unknown) => current && setHealthAnswer((prev) => ({ key: range, data: prev?.data ?? null, error: message(err) })));
    return () => {
      current = false;
    };
  }, [range]);

  // Coverage needs the Woreda named (the backend does not take it from the token): the one on the Supervisor's /me scope.
  const scopeWoreda = useAuthStore((s) => s.profile?.scope?.woredas?.[0] ?? "");
  useEffect(() => {
    if (!scopeWoreda) return;
    let current = true;
    fetchCoverage(scopeWoreda)
      .then((data) => current && setCoverageAnswer({ key: "", data, error: null }))
      .catch((err: unknown) => current && setCoverageAnswer((prev) => ({ key: "", data: prev?.data ?? null, error: message(err) })));
    return () => {
      current = false;
    };
  }, [scopeWoreda]);

  const health = healthAnswer?.data ?? null;
  const coverage = coverageAnswer?.data ?? null;
  const healthError = healthAnswer?.key === range ? healthAnswer.error : null;
  const coverageError = coverageAnswer?.error ?? null;

  const woredaCode = health?.code ?? coverage?.woreda ?? scopeWoreda;
  // Display names are a nicety: without the geo Master Data the screen falls back to the codes.
  const areaNames = useAreaNames([woredaCode]);
  const woredaName = health?.name && health.name !== health.code ? health.name : areaNames[woredaCode] ?? woredaCode;

  const extra = useMemo(() => kebeleExtras(health, coverage), [health, coverage]);
  const kebeleCount = health?.kebeles.length ?? coverage?.kebeles.length ?? 0;
  const updated = formatDate(health?.updatedAt ?? null);
  const description =
    kebeleCount > 0
      ? `Kebele-level performance across ${kebeleCount} kebeles${coverage ? ` · ${coverage.summary.uncovered} uncovered` : ""}${updated ? ` · updated ${updated}` : ""}`
      : "Kebele-level performance across your woreda";

  return (
    <div className="flex w-full flex-col gap-4">
      <PageHeader
        hiddenTitle={woredaName ? `${woredaName} programme health` : "Programme health"}
        description={description}
        actions={<DateRangeDropdown ranges={RANGES} defaultValue={DEFAULT_RANGE} onChange={setRange} />}
      />

      {healthError && <ErrorAlert message={`Could not load programme health: ${healthError}`} />}
      {coverageError && <ErrorAlert message={`Could not load kebele coverage: ${coverageError}`} />}

      {/* Live strip */}
      <div role="status" className="flex items-center gap-2.5 rounded-lg border border-brand-border bg-brand-mint px-4 py-2.5 text-[13px] text-ink-soft">
        <span className="h-2 w-2 shrink-0 rounded-full bg-brand-green" aria-hidden="true" />
        <p>
          <span className="font-semibold text-ink">Live:</span> Programme health metrics are updated in real-time from field agent submissions across all kebeles in {woredaName || "your woreda"}.
        </p>
      </div>

      {/* KPI tiles, each from its own feature API */}
      <KpiTiles range={range} />

      {/* The Kebeles of the Supervisor's Woreda side by side: counts from the APIs, with health and coverage. */}
      {woredaCode && <AreaComparison level="kebele" woreda={woredaCode} woredaName={woredaName} extra={extra} />}
    </div>
  );
}
