"use client";

import { useEffect, useState } from "react";
import { fetchFarmerDetails } from "@/features/farmers";
import { fetchAgentRecord, listWholeTeam, type ApiAgent } from "@/features/agents";
import { useAuthStore } from "@/store/useAuthStore";

// GET /surveys/{id}/responses gives the farmer and the collector as internal ids only (farmer_id is the registry
// internal_record_id). collector_da_id is the DA-ID when an officer collects for a DA, but the collecting user's
// username when a DA collects for themself. This reads their Farmer-ID / name once per id, so the Answers table can
// show "FR-…" and the DA's name. An id that cannot be read (out of scope, not found) stays as it is.

export interface FarmerLabel {
  /** Functional Farmer-ID, e.g. "FR-821910965037". */
  farmerId: string;
  name: string;
}

// The lookups are kept for the signed-in user only (cleared when another user signs in), and a lookup that came back
// empty is not kept, so it is tried again next time.
const farmerCache = new Map<string, Promise<FarmerLabel | null>>();
const agentCache = new Map<string, Promise<string | null>>();
let cacheUser: string | null = null;
const forCurrentUser = () => {
  const user = useAuthStore.getState().user?.id ?? "";
  if (user === cacheUser) return;
  cacheUser = user;
  farmerCache.clear();
  agentCache.clear();
  teamNames = null;
};
const dropIfEmpty = <T,>(cache: Map<string, Promise<T | null>>, id: string) => {
  const entry = cache.get(id)!;
  void entry.then((v) => {
    if (v === null && cache.get(id) === entry) cache.delete(id);
  });
  return entry;
};

const farmerLabel = (id: string) => {
  forCurrentUser();
  if (!farmerCache.has(id)) {
    farmerCache.set(
      id,
      fetchFarmerDetails(id)
        .then((d) => {
          const name = [d.first_name, d.middle_name, d.last_name].filter(Boolean).join(" ") || d.record_name || "";
          return d.functional_record_id ? { farmerId: d.functional_record_id, name } : null;
        })
        .catch(() => null),
    );
  }
  return dropIfEmpty(farmerCache, id);
};

/** The keys a collector id can be: the DA-ID, the portal User (email) and its part before "@" (a username). */
export function collectorKeys(a: Pick<ApiAgent, "da_id" | "user" | "email">): string[] {
  const keys = [a.da_id, a.user, a.email, a.user?.split("@")[0], a.email?.split("@")[0]];
  return [...new Set(keys.filter((k): k is string => !!k?.trim()).map((k) => k.trim().toLowerCase()))];
}

/** The caller's team (GET /agents/my-team) by every collector key, read once: one call names most collectors. */
let teamNames: Promise<Map<string, string>> | null = null;
const teamByCollector = () => {
  teamNames ??= listWholeTeam()
    .then((agents) => {
      const map = new Map<string, string>();
      for (const a of agents) {
        const name = a.full_name?.trim();
        if (name) for (const k of collectorKeys(a)) if (!map.has(k)) map.set(k, name);
      }
      return map;
    })
    .catch(() => {
      // Not kept: the next lookup reads the team again.
      teamNames = null;
      return new Map<string, string>();
    });
  return teamNames;
};

/** The collector's name: from the team, else from GET /agents/{id} (a DA outside the team, or an older row). */
const agentName = (id: string) => {
  forCurrentUser();
  if (!agentCache.has(id)) {
    agentCache.set(
      id,
      teamByCollector().then(
        (team) => team.get(id.trim().toLowerCase()) ?? fetchAgentRecord(id).then((a) => a.full_name?.trim() || null).catch(() => null),
      ),
    );
  }
  return dropIfEmpty(agentCache, id);
};

const unique = (ids: (string | null | undefined)[]) => [...new Set(ids.filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b));

/** Farmer-ID / name per farmer_id and DA name per collector_da_id, for the ids given; filled in as they load. */
export function useResponseLabels(farmerIds: (string | null | undefined)[], collectorIds: (string | null | undefined)[]) {
  const farmerKey = unique(farmerIds).join(",");
  const collectorKey = unique(collectorIds).join(",");
  const [farmers, setFarmers] = useState<Record<string, FarmerLabel>>({});
  const [collectors, setCollectors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!farmerKey) return;
    let live = true;
    const ids = farmerKey.split(",");
    void Promise.all(ids.map(farmerLabel)).then((labels) => {
      if (!live) return;
      setFarmers(Object.fromEntries(ids.flatMap((id, i) => (labels[i] ? [[id, labels[i]]] : []))));
    });
    return () => {
      live = false;
    };
  }, [farmerKey]);

  useEffect(() => {
    if (!collectorKey) return;
    let live = true;
    const ids = collectorKey.split(",");
    void Promise.all(ids.map(agentName)).then((names) => {
      if (!live) return;
      setCollectors(Object.fromEntries(ids.flatMap((id, i) => (names[i] ? [[id, names[i]]] : []))));
    });
    return () => {
      live = false;
    };
  }, [collectorKey]);

  return { farmers, collectors };
}
