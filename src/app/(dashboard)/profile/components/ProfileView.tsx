"use client";

import { useEffect, useState } from "react";
import { BackLink } from "@/components/ui/BackLink";
import { Banner } from "@/components/ui/Banner";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageLoader } from "@/components/ui/PageLoader";
import { AGENT_PROFILE } from "@/features/farmers";
import { usePortalUser } from "@/features/auth";
import { changedFields, clearMyProfileCache, createRequestOps, describeProfileError, fetchMyProfile, isPendingChange, profileFieldLabel, submitChangeRequest, type ChangeRequestInput, type DaProfile, type MyProfile } from "@/features/profile";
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
  const role = useAuthStore((s) => s.role);
  const authUser = useAuthStore((s) => s.user);
  const authProfile = useAuthStore((s) => s.profile);
  // The user's designation from /me; without one a DA is "Development Agent" and the others their role name.
  const designation = authProfile?.designation?.trim() || null;
  const roleLabel = designation || (role === "DA" ? "Development Agent" : (authProfile?.roleLabel ?? ROLE_LABELS[role]));
  const [editing, setEditing] = useState(false);
  const [loaded, setLoaded] = useState<{ data: MyProfile | null; error: string | null } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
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

  // One request per section, idempotent on client_op_id: the same request sent again (a retry after a timeout or a
  // network error) carries the id of its first try, so it does not create a second one.
  // Used by the edit form and by the family, education and certificate sections; rejects with the backend's refusal.
  const sendRequest = async (request: Pick<ChangeRequestInput, "section" | "action" | "changes">, labels: string[]) => {
    // Own record: the request names the signed-in user's portal User (user_id); the backend never takes it from the session.
    if (!userId) throw new Error("Your account could not be confirmed with the server, so the request was not sent. Reload the page or sign in again.");
    const payload = { ...request, userId };
    const created = await submitChangeRequest({ ...payload, reason: "Updated from My profile", clientOpId: ops.idFor(payload) });
    ops.done(payload);
    setNotice(`Your update to ${labels.join(", ").toLowerCase()} was sent for approval (request ${created.name}). Your profile shows the current values until it is approved.`);
    reload();
  };
  const submitChanges = async (request: Pick<ChangeRequestInput, "section" | "action" | "changes">, labels: string[]) => {
    await sendRequest(request, labels);
    setEditing(false);
  };
  /** An Executive only reads their profile: no edit form and no list changes. */
  const canEdit = role !== "Executive";
  const requestListChange = canEdit ? (request: Pick<ChangeRequestInput, "section" | "action" | "changes">, label: string) => sendRequest(request, [label]) : undefined;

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

      {notice && (
        <Banner tone="success" onDismiss={() => setNotice(null)}>
          {notice}
        </Banner>
      )}

      {/* The requests still open: a Pending one waits for a decision in the Approvals inbox (it cannot be withdrawn
          here); an Approved one stays open until the DA Registry applies it, and blocks a new request for its fields. */}
      {openRequests.map((r) => (
        <Banner key={r.name} tone={isPendingChange(r.status) ? "warning" : "info"} title={`${r.section ?? "Profile"} change · ${r.status_label || r.status}`}>
          {changedFields(r).map(profileFieldLabel).join(", ") || "Requested change"} · request {r.name}
          {!isPendingChange(r.status) && " · waiting to be applied in the DA Registry"}
        </Banner>
      ))}

      {my && (
        <>
          <DaDemographicsSection editing={editing} profile={my.profile} onEdit={canEdit ? startEditing : undefined} onCancel={() => setEditing(false)} onSubmit={submitChanges} />
          {/* The Admin's profile has no "My change requests". */}
          {role !== "Admin" && <ChangeRequestsSection refreshKey={attempt} userId={userId} resolvingUser={resolvingUser} />}
          <DependentsSection members={my.profile.family_members ?? []} onRequest={requestListChange} />
          <QualificationsSection qualifications={my.profile.qualifications ?? []} daId={my.profile.da_id || undefined} refreshKey={attempt} onRequest={requestListChange} />
        </>
      )}
      {/* Leave & absence is a Part 2 feature (sample data, no API yet): hidden until it is built. */}
    </div>
  );
}
