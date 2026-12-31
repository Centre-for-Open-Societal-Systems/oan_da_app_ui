"use client";

import { useEffect, useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { EmptyState } from "@/components/ui/EmptyState";
import { Spinner } from "@/components/ui/Spinner";
import { DependentsSection } from "@/app/(dashboard)/profile/components/DependentsSection";
import { QualificationsSection } from "@/app/(dashboard)/profile/components/QualificationsSection";
import { createRequestOps, describeProfileError, fetchAgentProfile, submitChangeRequest, type MyProfile, type ProfileListRequest } from "@/features/profile";

type Loaded = { profile: MyProfile } | { error: string } | null;

interface Props {
  daId: string;
  /** The DA's portal User: a change request for them names it. Without one, nothing can be requested. */
  user?: string;
}

/** The reason recorded on a request a Supervisor sends for a DA from this tab. */
const REQUEST_REASON = "Requested by the Woreda Supervisor from the DA's profile";

// The Documents tab: the DA's education records and certificates as My Profile shows them, read from the DA's own
// registry profile (GET /profile/agents/{da_id}); a certificate opens through a short-lived link asked for on every
// View. The Supervisor of the DA's Woreda (the backend's `can_request`) can also send change requests for the DA from
// here, for the education records, the certificates and the family members; everyone else reads only.
export function AgentDocuments({ daId, user }: Props) {
  const [loaded, setLoaded] = useState<Loaded>(null);
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [ops] = useState(createRequestOps);

  useEffect(() => {
    let current = true;
    fetchAgentProfile(daId).then(
      (profile) => current && setLoaded({ profile }),
      (err: unknown) => current && setLoaded({ error: describeProfileError(err) }),
    );
    return () => {
      current = false;
    };
  }, [daId, attempt]);

  if (loaded === null) {
    return (
      <div className="flex items-center justify-center gap-2 py-10 text-[13px] text-muted">
        <Spinner /> Loading documents…
      </div>
    );
  }
  if ("error" in loaded) {
    return <EmptyState tone="error" title="Documents could not be loaded" hint={loaded.error} actionLabel="Try again" onAction={() => setAttempt((n) => n + 1)} />;
  }

  const { profile, can_request: canRequest } = loaded.profile;
  // One request per change, idempotent on client_op_id: the same request sent again carries the id of its first try.
  // Rejects with the backend's refusal, which the form shows.
  const sendRequest =
    canRequest && user
      ? async (request: ProfileListRequest, label: string) => {
          const payload = { ...request, userId: user };
          const created = await submitChangeRequest({ ...payload, reason: REQUEST_REASON, clientOpId: ops.idFor(payload) });
          ops.done(payload);
          setNotice(`The ${label} request (${created.name}) was sent for approval. The profile shows the current values until it is approved.`);
          setAttempt((n) => n + 1);
        }
      : undefined;

  return (
    <div className="flex flex-col gap-6">
      {notice && (
        <Banner tone="success" onDismiss={() => setNotice(null)}>
          {notice}
        </Banner>
      )}
      {canRequest && !user && <Banner tone="info">This DA has no portal user yet, so a change cannot be requested for them. Ask the Admin to link one.</Banner>}
      <QualificationsSection qualifications={profile.qualifications ?? []} daId={daId} refreshKey={attempt} onRequest={sendRequest} otherDa whose="this DA's" />
      {/* The family members are shown to the Supervisor who may ask for changes to them. */}
      {canRequest && <DependentsSection members={profile.family_members ?? []} onRequest={sendRequest} whose="this DA's" />}
    </div>
  );
}
