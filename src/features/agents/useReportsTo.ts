"use client";

import { useEffect, useState } from "react";
import { resolveReportsTo, type ReportsToSources } from "./myTeam";

/**
 * The name of the person the signed-in user reports to (see resolveReportsTo for the order of sources), once `ready`:
 * the team list has answered. Null while unknown or when nobody is named.
 */
export function useReportsTo({ ready, teamBossName, isDA, profileBossId }: ReportsToSources & { ready: boolean }): string | null {
  const [resolved, setResolved] = useState<{ key: string; name: string | null } | null>(null);
  const key = ready ? JSON.stringify([teamBossName, isDA, profileBossId]) : null;
  useEffect(() => {
    if (!ready) return;
    let current = true;
    const at = JSON.stringify([teamBossName, isDA, profileBossId]);
    void resolveReportsTo({ teamBossName, isDA, profileBossId }).then((name) => current && setResolved({ key: at, name }));
    return () => {
      current = false;
    };
  }, [ready, teamBossName, isDA, profileBossId]);
  return resolved !== null && resolved.key === key ? resolved.name : null;
}
