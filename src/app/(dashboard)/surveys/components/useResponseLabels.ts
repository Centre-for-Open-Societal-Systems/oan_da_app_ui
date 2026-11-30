"use client";

import { useEffect, useState } from "react";
import { fetchFarmerDetails } from "@/features/farmers";
import { fetchAgentRecord } from "@/features/agents";

// GET /surveys/{id}/responses gives the farmer and the collector as internal ids only (farmer_id is the registry
// internal_record_id, collector_da_id the DA Registry id). This reads their Farmer-ID / name once per id, so the
// Answers table can show "FR-…" and the DA's name. An id that cannot be read (out of scope, not found) stays as it is.

export interface FarmerLabel {
  /** Functional Farmer-ID, e.g. "FR-821910965037". */
  farmerId: string;
  name: string;
}

const farmerCache = new Map<string, Promise<FarmerLabel | null>>();
const agentCache = new Map<string, Promise<string | null>>();

const farmerLabel = (id: string) => {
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
  return farmerCache.get(id)!;
};

const agentName = (id: string) => {
  if (!agentCache.has(id)) agentCache.set(id, fetchAgentRecord(id).then((a) => a.full_name?.trim() || null).catch(() => null));
  return agentCache.get(id)!;
};

const unique = (ids: (string | null | undefined)[]) => [...new Set(ids.filter((v): v is string => !!v))].sort();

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
