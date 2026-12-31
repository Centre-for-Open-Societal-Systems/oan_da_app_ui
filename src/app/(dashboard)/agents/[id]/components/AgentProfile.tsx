"use client";

import { Fragment, useEffect, useState, type JSX } from "react";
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
import { ACTIVE_TONE, FAYDA_TONE } from "@/features/agents";
import { listFarmers } from "@/features/farmers";
import { logFailedRequest } from "@/lib/devLog";
import { CODE_ATTRIBUTES, CodeSelect, type CodeAttribute } from "@/features/codes";
import { describeChangeRequestError, PROFILE_EDIT_FIELDS, submitChangeRequest } from "@/features/profile";
import { Input } from "@/components/ui/Input";
import type { Agent } from "@/features/agents";
import { BackLink } from "@/components/ui/BackLink";
import { AgentDocuments } from "./AgentDocuments";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/store/useAuthStore";
import type { Role } from "@/lib/rbac";

/** Roles that may ask for a change to another DA's profile (POST /profile/change-requests with the DA's user_id): the
 * backend takes it only from the Supervisor of the DA's Woreda. Empty: "Request update" is hidden for every role for
 * now; add "Supervisor" back to show it again. */
const REQUEST_UPDATE_ROLES: readonly Role[] = [];

type Tab = "overview" | "documents";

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

/** The fields a profile change request can change for a DA from here, as the change request names them (the education level follows the DA's education records). */
const UPDATE_FIELDS = { mobile: "Phone", specialisation: "Specialisation" } as const;
type UpdateField = keyof typeof UPDATE_FIELDS;
/** The update fields the registry holds as Master Data codes: the new value is picked from the code list and sent as its code. */
const UPDATE_CODE_LISTS: Partial<Record<UpdateField, CodeAttribute>> = { specialisation: CODE_ATTRIBUTES.specialisation };
interface UpdateDraft {
  field: UpdateField;
  value: string;
  reason: string;
  /** One id per opened form, so a retried request is not recorded twice. */
  opId: string;
}
const MIN_UPDATE_REASON = 3;
const canSubmitUpdate = (u: UpdateDraft) => u.value.trim() !== "" && u.reason.trim().length >= MIN_UPDATE_REASON;

/**
 * How many farmers the Farmer Registry has in a Kebele (GET /farmers filtered by kebele_code, its total): undefined
 * while loading, null when it could not be read, 0 without a Kebele.
 */
function useKebeleFarmerCount(kebeleCode: string | undefined): number | null | undefined {
  const [count, setCount] = useState<{ kebele: string; total: number | null } | null>(null);
  useEffect(() => {
    if (!kebeleCode) return;
    let current = true;
    listFarmers({ pageSize: 1, filterBy: { kebele_code: { eq: kebeleCode } } }).then(
      ({ total }) => current && setCount({ kebele: kebeleCode, total }),
      (err: unknown) => {
        logFailedRequest(`Farmer count of Kebele ${kebeleCode}`, err);
        if (current) setCount({ kebele: kebeleCode, total: null });
      },
    );
    return () => {
      current = false;
    };
  }, [kebeleCode]);
  if (!kebeleCode) return 0;
  return count?.kebele === kebeleCode ? count.total : undefined;
}

// Appendix C.2 "DA profile 360": tabs Overview / Documents; Request update. `agent` shows names for its coded fields;
// `specialisationCode` is the DA's specialisation as the registry holds it, sent as the old value of a change to it.
export function AgentProfile({ agent, specialisationCode }: { agent: Agent; specialisationCode?: string }) {
  const [tab, setTab] = useState<Tab>("overview");
  const canRequestUpdate = REQUEST_UPDATE_ROLES.includes(useAuthStore((s) => s.role));
  const linkedFarmers = useKebeleFarmerCount(agent.kebeleCode);
  const has = (v: string | undefined) => !!v && v.trim() !== "" && v !== "—";
  // The header line after the DA-ID; linked farmers: the farmers of the DA's Kebele in the Farmer Registry.
  const headerFacts = [
    has(agent.specialisation) && { key: "spec", node: <span className="font-medium text-slate-700">{agent.specialisation}</span> },
    has(agent.kebele) && { key: "area", node: <span>{[agent.kebele, agent.woreda].filter(has).join(", ")}</span> },
    has(agent.region) && { key: "region", node: <span>{agent.region}</span> },
    // Shown for every DA: without a Kebele nothing is linked, so it reads 0.
    {
      key: "farmers",
      node: (
        <span className="inline-flex items-center gap-1 font-medium text-brand-green" title={!agent.kebeleCode ? "No Kebele assigned" : linkedFarmers === null ? "Could not be read from the Farmer Registry" : `Farmers in ${agent.kebele}, from the Farmer Registry`}>
          <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true"><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8z" /></svg>
          {linkedFarmers === undefined ? "…" : linkedFarmers === null ? "—" : linkedFarmers.toLocaleString()} linked farmer{linkedFarmers === 1 ? "" : "s"}
        </span>
      ),
    },
  ].filter((f): f is { key: string; node: JSX.Element } => !!f);
  const [update, setUpdate] = useState<UpdateDraft | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const initials = agent.fullName.split(" ").map((p) => p[0]).slice(0, 2).join("");

  const openUpdate = () => {
    setUpdateError(null);
    setUpdate({ field: "mobile", value: "", reason: "", opId: crypto.randomUUID() });
  };

  // POST /profile/change-requests for this DA: the request names the DA's portal User, and carries the field's value
  // now (old) and the one asked for (new). The registry record changes once the request is approved.
  const submitUpdate = async () => {
    if (!update || !canSubmitUpdate(update)) return;
    if (!agent.user) {
      setUpdateError(`${agent.fullName} has no portal user yet, so a change cannot be requested for them. Ask the Admin to link one.`);
      return;
    }
    const current = update.field === "mobile" ? agent.phone : specialisationCode;
    setSubmitting(true);
    setUpdateError(null);
    try {
      const created = await submitChangeRequest({
        userId: agent.user,
        section: PROFILE_EDIT_FIELDS[update.field],
        action: "update",
        changes: [{ property: update.field, old: has(current) ? current : null, new: update.value.trim() }],
        reason: update.reason.trim(),
        clientOpId: update.opId,
      });
      setUpdate(null);
      setNotice(`Update request ${created.name} for ${UPDATE_FIELDS[update.field].toLowerCase()} was sent for approval. The profile shows the current value until it is approved.`);
    } catch (err) {
      setUpdateError(describeChangeRequestError(err));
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
            <div className="flex h-14 w-14 sm:h-16 sm:w-16 shrink-0 items-center justify-center rounded-2xl bg-sidebar text-[18px] sm:text-[22px] font-bold text-white shadow-sm ring-4 ring-emerald-50">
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
                {/* Only the parts the record has: no "—" or "Unassigned" placeholders. */}
                {headerFacts.map((fact) => (
                  <Fragment key={fact.key}>
                    <span className="text-slate-300" aria-hidden="true">•</span>
                    {fact.node}
                  </Fragment>
                ))}
              </div>
            </div>
          </div>
          {canRequestUpdate && (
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
          )}
        </div>
      </Card>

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
                  {agent.kebele !== "—" && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11.5px] font-semibold text-emerald-700 border border-emerald-200/70">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-600 animate-pulse" />
                      Assigned
                    </span>
                  )}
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
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">Effective Since</span>
                      <p className="mt-1 text-[12.5px] font-semibold text-ink">{agent.joinedAt}</p>
                    </div>
                  </div>
                )}
              </div>

            </div>
          </div>
        )}

        {/* Documents: the DA's education records and certificates, as on My Profile. */}
        {tab === "documents" && (
          <div className="p-4 sm:p-5 md:p-6">
            <AgentDocuments daId={agent.daId} user={agent.user} />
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
              {UPDATE_CODE_LISTS[update.field] ? (
                <CodeSelect id="update-value" attribute={UPDATE_CODE_LISTS[update.field]!} label={UPDATE_FIELDS[update.field]} value={update.value} onChange={(code) => setUpdate({ ...update, value: code })} />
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
