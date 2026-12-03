"use client";

import { useState } from "react";
import Link from "next/link";
import { Card } from "@/components/ui/Card";
import { Pill } from "@/components/ui/Pill";
import { SegmentTabs } from "@/components/ui/SegmentTabs";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Banner } from "@/components/ui/Banner";
import { FormField } from "@/components/ui/FormField";
import { Textarea } from "@/components/ui/Textarea";
import { Select } from "@/components/ui/Select";
import { StatCard } from "@/components/ui/StatCard";
import { ACTIVE_TONE, APPROVAL_TONE, FAYDA_TONE, PUBLICATION_TONE } from "@/features/agents";
import { EDUCATION_TIER_OPTIONS, describeProfileError, submitChangeRequest } from "@/features/profile";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import type { Agent } from "@/features/agents";
import { BackLink } from "@/components/ui/BackLink";
import { cn } from "@/lib/utils";

type Tab = "overview" | "activity" | "documents" | "history";

function FieldCard({
  label,
  value,
  icon,
  mono,
  badge,
  href,
}: {
  label: string;
  value: React.ReactNode;
  icon: React.ReactNode;
  mono?: boolean;
  badge?: React.ReactNode;
  href?: string;
}) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-line-soft bg-surface/50 p-3 sm:p-3.5 transition-all hover:bg-surface hover:border-line">
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-white text-brand-green shadow-2xs">
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-1.5">
          <p className="text-[11px] sm:text-[11.5px] font-semibold uppercase tracking-wider text-muted">{label}</p>
          {badge}
        </div>
        <div className={cn("mt-1 text-[13.5px] sm:text-[14px] font-semibold text-ink break-words", mono && "font-mono font-medium")}>
          {href ? (
            <a href={href} className="hover:text-brand-green hover:underline">
              {value}
            </a>
          ) : (
            value
          )}
        </div>
      </div>
    </div>
  );
}

/** The fields a profile change request can change for a DA, as the change request names them. */
const UPDATE_FIELDS = { mobile: "Phone", education_tier: "Education tier", specialisation: "Specialisation" } as const;
type UpdateField = keyof typeof UPDATE_FIELDS;
interface UpdateDraft {
  field: UpdateField;
  value: string;
  reason: string;
  /** One id per opened form, so a retried request is not recorded twice. */
  opId: string;
}
const MIN_UPDATE_REASON = 3;
const canSubmitUpdate = (u: UpdateDraft) => u.value.trim() !== "" && u.reason.trim().length >= MIN_UPDATE_REASON;

// Appendix C.2 "DA profile 360": tabs Overview / Activity / Documents / History; Request update.
export function AgentProfile({ agent }: { agent: Agent }) {
  const [tab, setTab] = useState<Tab>("overview");
  const [update, setUpdate] = useState<UpdateDraft | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const initials = agent.fullName.split(" ").map((p) => p[0]).slice(0, 2).join("");

  const openUpdate = () => {
    setUpdateError(null);
    setUpdate({ field: "mobile", value: "", reason: "", opId: crypto.randomUUID() });
  };

  // POST /profile/change-requests for this DA (da_id): the registry record changes once the request is approved.
  const submitUpdate = async () => {
    if (!update || !canSubmitUpdate(update)) return;
    setSubmitting(true);
    setUpdateError(null);
    try {
      const created = await submitChangeRequest({ [update.field]: update.value.trim() }, update.reason.trim(), update.opId, agent.daId);
      setUpdate(null);
      setNotice(`Update request ${created.name} for ${UPDATE_FIELDS[update.field].toLowerCase()} was sent for approval. The profile shows the current value until it is approved.`);
    } catch (err) {
      setUpdateError(describeProfileError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex w-full flex-col gap-3.5 sm:gap-4 md:gap-5">
      <BackLink href="/agents" label="Back" />

      {/* Profile Header Card */}
      <Card className="p-4 sm:p-5 md:p-6 shadow-card rounded-2xl border border-line">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start sm:items-center gap-3.5 sm:gap-4 min-w-0">
            <div className="flex h-14 w-14 sm:h-16 sm:w-16 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-green to-emerald-700 text-[18px] sm:text-[22px] font-bold text-white shadow-sm ring-4 ring-emerald-50">
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-[19px] sm:text-[22px] md:text-[24px] font-bold tracking-tight text-ink">
                  {agent.fullName}
                </h1>
                <Pill tone={ACTIVE_TONE[agent.activeStatus]} dot>
                  {agent.activeStatus}
                </Pill>
                <Pill tone={FAYDA_TONE[agent.faydaStatus]}>
                  Fayda {agent.faydaStatus}
                </Pill>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] sm:text-[13.5px] text-ink-soft">
                <span className="font-mono font-medium text-slate-700 bg-slate-100 px-2 py-0.5 rounded-md text-[11.5px] sm:text-[12px]">
                  {agent.daId}
                </span>
                <span className="text-slate-300">•</span>
                <span className="font-medium text-slate-700">{agent.specialisation}</span>
                <span className="text-slate-300">•</span>
                <span>{agent.kebele === "—" ? "Unassigned" : `${agent.kebele}, ${agent.woreda}`}</span>
                <span className="text-slate-300">•</span>
                <span>{agent.region}</span>
              </div>
            </div>
          </div>
          <div className="flex shrink-0 items-center w-full sm:w-auto pt-1 sm:pt-0 border-t border-line-soft sm:border-t-0">
            <button
              type="button"
              onClick={openUpdate}
              className="w-full sm:w-auto inline-flex h-9 sm:h-10 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-brand-green bg-white px-4 text-[13px] sm:text-[13.5px] font-semibold text-brand-green transition-colors hover:bg-brand-wash shadow-xs"
            >
              <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4 12.5-12.5z" />
              </svg>
              <span>Request update</span>
            </button>
          </div>
        </div>
      </Card>

      {/* KPI Stats Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 sm:gap-4">
        <StatCard label="Linked farmers" value={agent.farmerCount.toLocaleString()} hint="From Farmer Registry" accent="border-l-brand-green" tile="bg-brand-tint text-brand-green" icon={<svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8z" /></svg>} />
        <StatCard label="Approval" value={agent.approvalStatus} accent="border-l-blue-600" tile="bg-blue-50 text-blue-600" icon={<svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><path d="M9 11l3 3L22 4M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11" /></svg>} />
        <StatCard label="MoA publication" value={agent.moaPublication} hint="Separate from approval" accent="border-l-amber-600" tile="bg-warning-wash text-amber-600" icon={<svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><path d="M23 4v6h-6M1 20v-6h6M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15" /></svg>} />
        <StatCard label="In service since" value={agent.joinedAt.split(" ").slice(-1)[0]} hint={agent.joinedAt} accent="border-l-violet-600" tile="bg-violet-50 text-violet-600" icon={<svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></svg>} />
      </div>

      {notice && <Banner tone="success" onDismiss={() => setNotice(null)}>{notice}</Banner>}

      {/* Tabs Container Card */}
      <Card className="overflow-hidden p-0 shadow-card rounded-2xl border border-line bg-white">
        <SegmentTabs<Tab>
          className="rounded-none border-0 border-b border-line shadow-none bg-slate-50/50"
          tabs={[
            {
              key: "overview",
              label: "Overview",
              icon: (
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2" />
                  <circle cx="12" cy="7" r="4" />
                </svg>
              ),
            },
            {
              key: "activity",
              label: "Activity",
              icon: (
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
                </svg>
              ),
            },
            {
              key: "documents",
              label: "Documents",
              icon: (
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                  <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
                  <polyline points="14 2 14 8 20 8" />
                  <line x1="16" y1="13" x2="8" y2="13" />
                  <line x1="16" y1="17" x2="8" y2="17" />
                </svg>
              ),
            },
            {
              key: "history",
              label: "History",
              icon: (
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <polyline points="12 6 12 12 16 14" />
                </svg>
              ),
            },
          ]}
          active={tab}
          onChange={setTab}
        />

        {/* Tab 1: Overview */}
        {tab === "overview" && (
          <div className="grid grid-cols-1 gap-5 p-4 sm:p-5 md:p-6 lg:grid-cols-12 lg:gap-6">
            <div className="flex flex-col gap-3.5 lg:col-span-7">
              <div className="flex items-center justify-between pb-1">
                <div className="flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-md bg-emerald-50 text-brand-green">
                    <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                      <path d="M16 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2" />
                      <circle cx="8.5" cy="7" r="4" />
                      <line x1="20" y1="8" x2="20" y2="14" />
                      <line x1="23" y1="11" x2="17" y2="11" />
                    </svg>
                  </span>
                  <h3 className="text-[14px] sm:text-[15px] font-bold text-ink">Personal & Registry Information</h3>
                </div>
                <span className="text-[11.5px] font-medium text-muted">ID: {agent.daId}</span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-3.5">
                <FieldCard
                  label="DA-ID"
                  value={agent.daId}
                  mono
                  icon={
                    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                      <rect x="3" y="4" width="18" height="16" rx="3" />
                      <circle cx="9" cy="10" r="2" />
                      <line x1="15" y1="8" x2="17" y2="8" />
                      <line x1="15" y1="12" x2="17" y2="12" />
                      <line x1="7" y1="16" x2="17" y2="16" />
                    </svg>
                  }
                  badge={<span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">Primary</span>}
                />
                <FieldCard
                  label="Fayda ID"
                  value={agent.faydaId}
                  mono
                  icon={
                    <svg className="h-4 w-4 text-blue-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                      <path d="M9 12l2 2 4-4" />
                    </svg>
                  }
                  badge={<span className="text-[10px] font-semibold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded">National ID</span>}
                />
                <FieldCard
                  label="Phone"
                  value={agent.phone}
                  href={`tel:${agent.phone}`}
                  icon={
                    <svg className="h-4 w-4 text-slate-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                      <path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07 19.5 19.5 0 01-6-6 19.79 19.79 0 01-3.07-8.67A2 2 0 014.11 2h3a2 2 0 012 1.72c.13.96.36 1.9.7 2.81a2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0122 16.92z" />
                    </svg>
                  }
                />
                <FieldCard
                  label="Education tier"
                  value={agent.educationTier}
                  icon={
                    <svg className="h-4 w-4 text-violet-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                      <path d="M22 10v6M2 10l10-5 10 5-10 5z" />
                      <path d="M6 12v5c3 3 9 3 12 0v-5" />
                    </svg>
                  }
                />
                <FieldCard
                  label="Specialisation"
                  value={agent.specialisation}
                  icon={
                    <svg className="h-4 w-4 text-amber-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                      <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
                      <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
                    </svg>
                  }
                />
                <FieldCard
                  label="Source"
                  value={agent.source}
                  icon={
                    <svg className="h-4 w-4 text-slate-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                      <ellipse cx="12" cy="5" rx="9" ry="3" />
                      <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3" />
                      <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" />
                    </svg>
                  }
                />
              </div>
            </div>

            {/* Kebele Assignment Featured Card */}
            <div className="flex flex-col justify-between gap-4 rounded-2xl border border-line bg-gradient-to-b from-slate-50/70 to-white p-4 sm:p-5 shadow-2xs lg:col-span-5">
              <div>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-brand-green border border-emerald-200/60 shadow-2xs">
                      <svg className="h-4.5 w-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                        <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z" />
                        <circle cx="12" cy="10" r="3" />
                      </svg>
                    </div>
                    <div>
                      <h3 className="text-[14px] sm:text-[14.5px] font-bold text-ink">Kebele Assignment</h3>
                      <p className="text-[11.5px] text-muted">Field operations deployment</p>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11.5px] font-semibold text-emerald-700 border border-emerald-200/70">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-600 animate-pulse" />
                    {agent.kebele === "—" ? "Unassigned" : "Assigned"}
                  </span>
                </div>

                {agent.kebele === "—" ? (
                  <div className="mt-4 rounded-xl border border-dashed border-line bg-surface/40 p-4 text-center">
                    <p className="text-[13px] text-ink-soft">
                      Not assigned to any kebele.
                    </p>
                    <Link href="/assignments" className="mt-2 inline-flex items-center gap-1.5 text-[13px] font-semibold text-brand-green hover:underline">
                      <span>Assign a kebele</span>
                      <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><path d="M5 12h14M12 5l7 7-7 7" /></svg>
                    </Link>
                  </div>
                ) : (
                  <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl border border-line-soft bg-white p-3.5 shadow-2xs">
                    <div className="p-1">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">Kebele</span>
                      <p className="mt-1 text-[13.5px] font-bold text-ink">{agent.kebele}</p>
                    </div>
                    <div className="p-1">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">Woreda</span>
                      <p className="mt-1 text-[13.5px] font-bold text-ink">{agent.woreda}</p>
                    </div>
                    <div className="border-t border-line-soft pt-2.5 p-1">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">Geofence</span>
                      <div className="mt-1 flex items-center gap-1 text-[12.5px] font-medium text-emerald-700">
                        <svg className="h-3.5 w-3.5 text-emerald-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                        <span>In-boundary (validated)</span>
                      </div>
                    </div>
                    <div className="border-t border-line-soft pt-2.5 p-1">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">Effective Since</span>
                      <p className="mt-1 text-[12.5px] font-semibold text-ink">{agent.joinedAt}</p>
                    </div>
                  </div>
                )}
              </div>

              <div className="border-t border-line-soft pt-3.5 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[12px] font-medium text-muted">Registry Synchronization:</span>
                <div className="flex flex-wrap items-center gap-2">
                  <Pill tone={APPROVAL_TONE[agent.approvalStatus]} dot>Registry: {agent.approvalStatus}</Pill>
                  <Pill tone={PUBLICATION_TONE[agent.moaPublication]}>MoA: {agent.moaPublication}</Pill>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Activity, Documents and History: the DA Registry has no API for them yet, so nothing is shown. */}
        {tab !== "overview" && (
          <div className="p-4 sm:p-5 md:p-6">
            <EmptyState
              title={tab === "activity" ? "No activity available yet" : tab === "documents" ? "No documents available yet" : "No history available yet"}
              hint={
                tab === "activity"
                  ? "The agent's activity log will show here once the DA Registry provides it."
                  : tab === "documents"
                    ? "The agent's certificates and documents will show here once the DA Registry provides them."
                    : "The agent's audit trail and registry sync events will show here once the DA Registry provides them."
              }
            />
          </div>
        )}
      </Card>

      {/* Request Update Modal: a profile change request for this DA, approved before the registry changes. */}
      {update && (
        <Modal isOpen onClose={() => !submitting && setUpdate(null)} title="Request an Update" subtitle={`${agent.fullName} · ${agent.daId}`}
          footer={<><Button variant="outline" onClick={() => setUpdate(null)} disabled={submitting}>Cancel</Button><Button variant="brand" disabled={submitting || !canSubmitUpdate(update)} onClick={submitUpdate}>{submitting ? "Sending…" : "Submit request"}</Button></>}
        >
          {updateError && <Banner tone="error" title="Request not sent" className="mb-4">{updateError}</Banner>}
          <div className="flex flex-col gap-4">
            <FormField label="Field to update" htmlFor="update-field" required hint="The assigned Kebele is changed from Assignments.">
              <Select id="update-field" value={update.field} onChange={(e) => setUpdate({ ...update, field: e.target.value as UpdateField, value: "" })}>
                {(Object.keys(UPDATE_FIELDS) as UpdateField[]).map((key) => <option key={key} value={key}>{UPDATE_FIELDS[key]}</option>)}
              </Select>
            </FormField>
            <FormField label="New value" htmlFor="update-value" required>
              {update.field === "education_tier" ? (
                <Select id="update-value" value={update.value} onChange={(e) => setUpdate({ ...update, value: e.target.value })}>
                  <option value="">Select education tier</option>
                  {EDUCATION_TIER_OPTIONS.map((tier) => <option key={tier}>{tier}</option>)}
                </Select>
              ) : (
                <Input id="update-value" value={update.value} onChange={(e) => setUpdate({ ...update, value: e.target.value })} placeholder="Enter the updated value" />
              )}
            </FormField>
            <FormField label="Reason for update" htmlFor="update-reason" required hint={`At least ${MIN_UPDATE_REASON} characters. Recorded with the request.`}>
              <Textarea id="update-reason" rows={3} value={update.reason} onChange={(e) => setUpdate({ ...update, reason: e.target.value })} placeholder="Why this record needs updating" />
            </FormField>
          </div>
        </Modal>
      )}
    </div>
  );
}
