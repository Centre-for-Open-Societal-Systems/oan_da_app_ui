"use client";

import { useEffect, useState } from "react";
import { BackLink } from "@/components/ui/BackLink";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageLoader } from "@/components/ui/PageLoader";
import { apiAgentToAgent, describeAgentError, fetchAgentRecord, useAgentCodeNames, type ApiAgent } from "@/features/agents";
import { useAreaNames } from "@/features/geo";
import { AgentProfile } from "./AgentProfile";

type State = { record: ApiAgent } | { error: string } | null;

// GET /da-services/agents/{da_id}: one DA read live from the DA Registry, 403 outside the caller's scope.
export function AgentProfileLoader({ daId }: { daId: string }) {
  const [state, setState] = useState<State>(null);
  const [attempt, setAttempt] = useState(0);
  // Education tier and specialisation come as Master Data codes; the profile shows their names.
  const { nameAgent } = useAgentCodeNames();
  // The record may carry its Region, Woreda and Kebele as codes only: their names come from the geo Master Data.
  const record = state && "record" in state ? state.record : null;
  const areaNames = useAreaNames(record ? [record.region, record.woreda, record.kebele] : []);

  useEffect(() => {
    let cancelled = false;
    fetchAgentRecord(daId)
      .then((record) => !cancelled && setState({ record }))
      .catch((err: unknown) => !cancelled && setState({ error: describeAgentError(err) }));
    return () => {
      cancelled = true;
    };
  }, [daId, attempt]);

  if (state === null) return <PageLoader label="Loading agent from the DA Registry…" />;

  if ("error" in state) {
    return (
      <div className="flex w-full flex-col gap-4">
        <BackLink href="/agents" label="Back" />
        <Card className="shadow-card">
          <EmptyState tone="error" title={`${daId} could not be loaded`} hint={state.error} actionLabel="Try again" onAction={() => setAttempt((n) => n + 1)} />
        </Card>
      </div>
    );
  }

  const named = (name: string | null | undefined, code: string | null | undefined) => name || (code ? areaNames[code] : undefined) || null;
  const agent = apiAgentToAgent({
    ...state.record,
    region_name: named(state.record.region_name, state.record.region),
    woreda_name: named(state.record.woreda_name, state.record.woreda),
    kebele_name: named(state.record.kebele_name, state.record.kebele),
  });
  return <AgentProfile agent={nameAgent(agent)} specialisationCode={agent.specialisation} />;
}
