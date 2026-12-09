"use client";

import { useAreaNames } from "@/features/geo";
import { useTeamKebeles } from "@/features/dashboard";
import { KebeleBreakdown } from "./KebeleBreakdown";

/**
 * DA home: the kebeles of the user's team (My Teams: their reports, else their boss's DAs) with each kebele's linked
 * farmers and agents. A team over several Woredas gets the Woreda column and filter.
 */
export function TeamKebelesSection() {
  const { rows, loading, error, woredas, woredaNames } = useTeamKebeles();
  const many = woredas.length > 1;
  const areaNames = useAreaNames(many ? [] : woredas);
  const woredaName = woredas[0] ? (woredaNames[woredas[0]] ?? areaNames[woredas[0]] ?? woredas[0]) : "";
  const title = many ? "Kebele breakdown - All Woredas" : `Kebele breakdown - ${woredaName ? `${woredaName} Woreda` : "Your Woreda"}`;

  return <KebeleBreakdown title={title} rows={rows} loading={loading} error={error} showWoreda={many} />;
}
