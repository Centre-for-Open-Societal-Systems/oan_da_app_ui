"use client";

import { useEffect, useState } from "react";
import { BackLink } from "@/components/ui/BackLink";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Modal } from "@/components/ui/Modal";
import { PageLoader } from "@/components/ui/PageLoader";
import { AGENT_PROFILE } from "@/features/farmers";
import { usePortalUser } from "@/features/auth";
import { clearMyProfileCache, createRequestOps, describeProfileError, fetchMyProfile, isPendingChange, submitChangeRequest, submitChangeRequestGroups, type ChangeRequestGroup, type ChangeRequestInput, type DaProfile, type MyProfile, useEditsNeedApproval } from "@/features/profile";
import { CODE_ATTRIBUTES, useCodeName } from "@/features/codes";
import { useAreaNames } from "@/features/geo";
import { ROLE_LABELS } from "@/lib/rbac";
import { useAuthStore } from "@/store/useAuthStore";
import { AgentHeader, type AgentHeaderInfo } from "./AgentHeader";
import { ChangeRequestsSection } from "./ChangeRequestsSection";
import { DaDemographicsSection } from "./DaDemographicsSection";
import { DependentsSection } from "./DependentsSection";
import { QualificationsSection } from "./QualificationsSection";

/** The header line from the registry profile (GET /profile/my_profile). */
function headerFromProfile(p: DaProfile, fallbackRole: string, designation: string | null): AgentHeaderInfo {
  const kebele = p.kebele_name || p.kebele;
  const place = [kebele ? `${kebele} kebele` : null, p.woreda_name || p.woreda, p.region_name || p.region].filter(Boolean);
  return {
    name: p.full_name || p.da_id,
    // The /me designation first, so the card matches the header; then the registry position.
    role: designation || p.position || fallbackRole,
    agentId: p.da_id,
    location: place.length ? place.join(", ") : "—",
    email: p.email || "—",
    phone: p.mobile || "—",
    status: p.active_status || "Active",
  };
}

/** The profile with each missing area name filled from Master Data, and `kebele` cleared when it is no kebele. */
function withAreaNames(p: DaProfile, kebeleCode: string | null, names: Record<string, string>): DaProfile {
  const nameOf = (code?: string | null) => (code ? names[code] : undefined) ?? null;
  return {
    ...p,
    region_name: p.region_name || nameOf(p.region),
    zone_name: p.zone_name || nameOf(p.zone),
    woreda_name: p.woreda_name || nameOf(p.woreda),
    kebele: kebeleCode,
    kebele_name: kebeleCode ? p.kebele_name || nameOf(kebeleCode) : null,
  };
}

// The profile is read-only until the user clicks "Edit profile", which opens the demographics form; edits are sent
// as a change request (POST /profile/change-requests) that waits for approval in the Approvals inbox. Every role
// reads its own DA Registry profile (GET /profile/my_profile); the backend finds the record from the signed-in user.
export function ProfileView() {
  const needsApproval = useEditsNeedApproval();
  const role = useAuthStore((s) => s.role);
  const authUser = useAuthStore((s) => s.user);
  const authProfile = useAuthStore((s) => s.profile);
  // The user's designation from /me; without one a DA is "Development Agent" and the others their role name.
  const designation = authProfile?.designation?.trim() || null;
  const roleLabel = designation || (role === "DA" ? "Development Agent" : (authProfile?.roleLabel ?? ROLE_LABELS[role]));
  const [editing, setEditing] = useState(false);
  const [loaded, setLoaded] = useState<{ data: MyProfile | null; error: string | null } | null>(null);
  const [attempt, setAttempt] = useState(0);
  /** An edit was just sent for approval: the "Application submitted" dialog is open. */
  const [submitted, setSubmitted] = useState(false);
  // The portal User the requests and "My change requests" name: from /me only, never the Keycloak subject or an email.
  const { userId, resolving: resolvingUser } = usePortalUser();
  const [ops] = useState(createRequestOps);

  useEffect(() => {
    let cancelled = false;
    fetchMyProfile()
      .then((data) => !cancelled && setLoaded({ data, error: null }))
      .catch((err: unknown) => !cancelled && setLoaded({ data: null, error: describeProfileError(err) }));
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  // The other screens' shared copy of the profile is dropped too, so they see the change.
  const reload = () => {
    clearMyProfileCache();
    setAttempt((n) => n + 1);
  };
  const startEditing = () => setEditing(true);

  // One request of one section, idempotent on client_op_id: the same request sent again (a retry after a timeout or a
  // network error) carries the id of its first try, so it does not create a second one.
  // Used by the family, education and certificate sections; rejects with the backend's refusal.
  const sendRequest = async (request: Pick<ChangeRequestInput, "section" | "action" | "changes">) => {
    // Own record: the request names the signed-in user's portal User (user_id); the backend never takes it from the session.
    if (!userId) throw new Error("Your account could not be confirmed with the server, so the request was not sent. Reload the page or sign in again.");
    const payload = { ...request, userId };
    await submitChangeRequest({ ...payload, reason: "Updated from My profile", clientOpId: ops.idFor(payload) });
    ops.done(payload);
    setSubmitted(true);
    reload();
  };
  // The edit form: everything changed in it goes as one request, one group per section (contact details, specialisation,
  // marital status, photo). Idempotent on client_op_id like sendRequest.
  const submitChanges = async (groups: ChangeRequestGroup[]) => {
    if (!userId) throw new Error("Your account could not be confirmed with the server, so the request was not sent. Reload the page or sign in again.");
    const payload = { userId, changes: groups };
    await submitChangeRequestGroups({ userId, groups, reason: "Updated from My profile", clientOpId: ops.idFor(payload) });
    ops.done(payload);
    setSubmitted(true);
    reload();
    setEditing(false);
  };
  /** Every role may edit their own profile and its lists (Dependents, Qualifications), each change as a request. */
  const requestListChange = (request: Pick<ChangeRequestInput, "section" | "action" | "changes">) => sendRequest(request);

  const raw = loaded?.data ?? null;
  // The registry sometimes sends an area code without its name (e.g. kebele_name null): the name is read from geo
  // Master Data. A user posted at Woreda level (a Supervisor) has the woreda code in `kebele` too: that is no kebele,
  // so it is dropped and the Kebele line is not shown.
  const p = raw?.profile;
  const kebeleCode = p?.kebele && p.kebele !== p.woreda ? p.kebele : null;
  const areaNames = useAreaNames([
    p && !p.region_name ? p.region : null,
    p && !p.zone_name ? p.zone : null,
    p && !p.woreda_name ? p.woreda : null,
    p && !p.kebele_name ? kebeleCode : null,
  ]);
  const my = raw ? { ...raw, profile: withAreaNames(raw.profile, kebeleCode, areaNames) } : null;
  // A user whose registry profile could not be read still sees their own identity from /me, never the sample.
  // The position comes as its DA_POSITION code; the header shows its name.
  const positionName = useCodeName(CODE_ATTRIBUTES.position);
  const headerInfo: AgentHeaderInfo = my
    ? headerFromProfile({ ...my.profile, position: positionName(my.profile.position) || null }, roleLabel, designation)
    : authUser
      ? {
          name: authUser.name ?? "—",
          role: roleLabel,
          agentId: authProfile?.daId ?? authUser.id ?? "—",
          location: authProfile?.scopeLabel ?? "—",
          email: authUser.email ?? "—",
          phone: "—",
          status: "Active",
        }
      : AGENT_PROFILE;
  const openRequests = my?.pending_requests ?? [];

  if (loaded === null) return <PageLoader label="Loading your profile from the DA Registry…" />;

  return (
    <div className="flex w-full flex-col gap-5 sm:gap-6">
      <BackLink href="/dashboard" />

      <AgentHeader info={headerInfo} pending={openRequests.some((r) => isPendingChange(r.status))} />

      {loaded.error && (
        <EmptyState tone="error" title="Your profile could not be loaded" hint={loaded.error} actionLabel="Try again" onAction={reload} className="rounded-xl border border-line bg-white shadow-card" />
      )}

      {/* Said in a dialog once an edit is sent, so it is not missed. The open requests are not listed on the page. */}
      <Modal
        isOpen={submitted}
        onClose={() => setSubmitted(false)}
        title={needsApproval ? "Application submitted" : "Changes saved"}
        icon={
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-brand-green">
            <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M20 6 9 17l-5-5" />
            </svg>
          </div>
        }
        footer={<Button variant="brand" onClick={() => setSubmitted(false)}>OK</Button>}
      >
        <p className="text-[14px] leading-relaxed text-ink">{needsApproval ? "Your application has been submitted. Please wait for approval." : "Your changes have been saved."}</p>
      </Modal>

      {my && (
        <>
          <DaDemographicsSection editing={editing} profile={my.profile} onEdit={startEditing} onCancel={() => setEditing(false)} onSubmit={submitChanges} />
          {/* Every role's own edits: "My change requests" where they wait for approval, else "My Edits". */}
          <ChangeRequestsSection refreshKey={attempt} userId={userId} resolvingUser={resolvingUser} />
          <DependentsSection members={my.profile.family_members ?? []} onRequest={requestListChange} />
          <QualificationsSection qualifications={my.profile.qualifications ?? []} daId={my.profile.da_id || undefined} refreshKey={attempt} onRequest={requestListChange} />
        </>
      )}
      {/* Leave & absence is a Part 2 feature (sample data, no API yet): hidden until it is built. */}
    </div>
  );
}
