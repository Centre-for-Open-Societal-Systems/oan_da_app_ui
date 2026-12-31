"use client";

import { useEffect, useRef, useState } from "react";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { Pill } from "@/components/ui/Pill";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/Spinner";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { TablePagination } from "@/components/ui/TablePagination";
import { RowAction } from "@/components/ui/RowAction";
import {
  describeCreditError,
  fetchCreditProfile,
  fetchLeadCreditInfo,
  formatEtb,
  listCreditApplications,
  type CreditApplication,
  type CreditPagination,
  type Farmer,
  type LeadCreditLine,
} from "@/features/farmers";

/** Why "New credit application" is off: A2C takes no new application through DA Services yet (backend PR #164). */
const NEW_CREDIT_DISABLED = "New credit applications are not available here yet.";
const PAGE_SIZE = 20;

const nameOf = (r: { first_name?: unknown; last_name?: unknown }) => [r.first_name, r.last_name].filter((v) => typeof v === "string" && v.trim()).join(" ");
const shown = (v: unknown): string => (v === null || v === undefined || v === "" ? "—" : typeof v === "number" ? v.toLocaleString("en-US") : String(v));
/** "farmer_data" → "Farmer data", for profile fields shown as A2C names them. */
const labelOf = (key: string) => key.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
const formatWhen = (v: unknown) => {
  if (typeof v !== "string" || !v) return "—";
  const d = new Date(v.replace(" ", "T"));
  return Number.isNaN(d.getTime()) ? v : d.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
};

// Profile fields shown in the summary grid; any other plain field A2C returns is listed under "More details".
const SUMMARY_KEYS = ["application_id", "status", "stage_label", "stage_id", "loan_amount", "loan_product_name", "bank", "first_name", "last_name", "woreda", "kebele", "farmer_id"];

type ListState = { key: string; items: CreditApplication[]; pagination: CreditPagination | null; error: string | null };
type Detail = { applicationId: string; profile: Record<string, unknown> | null; profileError: string | null; lines: LeadCreditLine[] | null; linesError: string | null };

/**
 * The farmer's Services page: Access to Credit, read from A2C through DA Services (backend PR #164,
 * docs/a2c-frontend.md). The list is GET /farmers/{farmer_id}/credit-applications; View opens the application's
 * full profile (…/{application_id}/full-profile) and, when the row has a lead, its credit lines
 * (…/leads/{lead_id}/credit-info). Labels and stages are A2C's own. The Marketplace tab is removed and a new
 * application cannot be started here yet.
 */
export function ServicesWorkspace({ farmer }: { farmer: Farmer }) {
  // A2C stores the shared Farmer-ID ("FR-…").
  const farmerId = farmer.regId ?? farmer.id;
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [list, setList] = useState<ListState | null>(null);
  const [selected, setSelected] = useState<CreditApplication | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  // View scrolls to the application's details below the table and moves focus there, so the user sees them open.
  const detailRef = useRef<HTMLDivElement>(null);
  const selectedId = selected?.application_id ?? null;
  useEffect(() => {
    const el = detailRef.current;
    if (!selectedId || !el) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    el.focus({ preventScroll: true });
  }, [selectedId]);

  const listKey = `${farmerId}:${page}:${reload}`;
  useEffect(() => {
    let live = true;
    listCreditApplications(farmerId, { page, pageSize: PAGE_SIZE }).then(
      ({ items, pagination }) => live && setList({ key: listKey, items, pagination, error: null }),
      (err: unknown) => live && setList({ key: listKey, items: [], pagination: null, error: describeCreditError(err) }),
    );
    return () => {
      live = false;
    };
  }, [farmerId, page, listKey]);

  // View: the full profile, and the lead's credit lines when the row has a lead.
  useEffect(() => {
    if (!selected) return;
    let live = true;
    const applicationId = selected.application_id;
    const leadId = typeof selected.lead_id === "string" && selected.lead_id ? selected.lead_id : null;
    void Promise.allSettled([fetchCreditProfile(farmerId, applicationId), leadId ? fetchLeadCreditInfo(farmerId, leadId) : Promise.resolve(null)]).then(([profile, lines]) => {
      if (!live) return;
      setDetail({
        applicationId,
        profile: profile.status === "fulfilled" ? profile.value : null,
        profileError: profile.status === "rejected" ? describeCreditError(profile.reason) : null,
        lines: lines.status === "fulfilled" ? lines.value : null,
        linesError: lines.status === "rejected" ? describeCreditError(lines.reason) : null,
      });
    });
    return () => {
      live = false;
    };
  }, [farmerId, selected]);

  const loading = list?.key !== listKey;
  const rows = loading ? [] : (list?.items ?? []);
  const listError = loading ? null : (list?.error ?? null);
  const pagination = loading ? null : (list?.pagination ?? null);
  const current = selected && detail?.applicationId === selected.application_id ? detail : null;

  const columns: Column<CreditApplication>[] = [
    { key: "id", header: "Application", className: "whitespace-nowrap", cell: (r) => <span className="font-mono text-[13px] font-semibold text-ink">{r.application_id}</span> },
    { key: "product", header: "Product", cell: (r) => shown(r.loan_product_name) },
    { key: "amount", header: "Amount", className: "whitespace-nowrap", cell: (r) => formatEtb(r.loan_amount) },
    { key: "bank", header: "Bank", className: "whitespace-nowrap", cell: (r) => shown(r.bank) },
    { key: "stage", header: "Stage", className: "whitespace-nowrap", cell: (r) => <Pill tone="amber" dot>{shown(r.stage_label || r.status)}</Pill> },
    {
      key: "action",
      header: "Action",
      align: "center",
      cell: (r) => (
        <RowAction icon="view" onClick={() => setSelected(r)}>
          {selected?.application_id === r.application_id ? "Viewing" : "View"}
        </RowAction>
      ),
    },
  ];

  const profile = current?.profile ?? null;
  const moreDetails = profile
    ? Object.entries(profile).filter(([k, v]) => !SUMMARY_KEYS.includes(k) && (typeof v === "string" || typeof v === "number" || typeof v === "boolean") && v !== "")
    : [];
  const documents = profile && Array.isArray(profile.supporting_documents) ? profile.supporting_documents.length : null;

  return (
    <>
      <PageHeader
        title={`Services - ${farmer.name}`}
        description="The farmer's credit applications with the partner bank. Assessment and approval happen at the bank; this view mirrors their status."
        showDescription
      />

      <Card className="overflow-hidden p-0 shadow-card">
        <div className="flex flex-col gap-3 border-b border-line px-5 py-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-2.5">
            <h2 className="text-[16px] font-bold text-ink">Credit applications</h2>
            {pagination && <span className="text-[13px] text-muted">{pagination.total.toLocaleString()} for {farmerId}</span>}
          </div>
          {/* Off for now: A2C takes no new application through DA Services yet. */}
          <span title={NEW_CREDIT_DISABLED} className="shrink-0">
            <Button type="button" variant="brand" size="md" disabled aria-describedby="new-credit-off" className="pointer-events-none">
              New credit application
            </Button>
          </span>
          <span id="new-credit-off" className="sr-only">{NEW_CREDIT_DISABLED}</span>
        </div>

        <DataTable
          itemLabel="applications"
          columns={columns}
          rows={rows}
          rowKey={(r) => r.application_id}
          minWidth="760px"
          paginate={false}
          showCount={false}
          state={loading ? "loading" : listError ? "error" : "ready"}
          onRetry={() => setReload((n) => n + 1)}
          emptyTitle={listError ?? "No credit applications for this farmer yet"}
          emptyHint={listError ? undefined : "Applications the partner bank receives for this farmer appear here."}
        />
        {listError && <p className="px-5 pb-4 text-[13px] text-danger" role="alert">{listError}</p>}
        {pagination && (
          <TablePagination
            page={pagination.page}
            pageSize={PAGE_SIZE}
            total={pagination.total}
            totalPages={pagination.total_pages}
            itemLabel="applications"
            onPageChange={(p: number) => {
              setSelected(null);
              setPage(p);
            }}
            onPageSizeChange={() => undefined}
          />
        )}
      </Card>

      {selected && (
        <div ref={detailRef} tabIndex={-1} aria-label={`Application ${selected.application_id}`} className="scroll-mt-4 outline-none">
        <Card className="flex flex-col gap-5 p-5 shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="flex flex-wrap items-center gap-3 text-[16px] font-bold text-ink">
              Application {selected.application_id}
              <Pill tone="amber" dot>{shown(selected.stage_label || selected.status)}</Pill>
            </h2>
            <Button type="button" variant="outline" size="md" onClick={() => setSelected(null)}>Close</Button>
          </div>

          {!current ? (
            <p className="flex items-center gap-2 text-[13.5px] text-muted"><Spinner className="h-4 w-4" /> Loading the application…</p>
          ) : current.profileError ? (
            <Banner tone="error">{current.profileError}</Banner>
          ) : (
            <>
              <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  ["Applicant", nameOf(profile ?? {}) || nameOf(selected) || "—"],
                  ["Status", shown(profile?.status ?? selected.status)],
                  ["Stage", shown(selected.stage_label ?? profile?.stage_label ?? profile?.stage_id)],
                  ["Amount", formatEtb((profile?.loan_amount as number | undefined) ?? selected.loan_amount)],
                  ["Product", shown(profile?.loan_product_name ?? selected.loan_product_name)],
                  ["Bank", shown(profile?.bank ?? selected.bank)],
                  ["Woreda", shown(profile?.woreda)],
                  ["Kebele", shown(profile?.kebele)],
                  ...(documents !== null ? [["Supporting documents", documents.toLocaleString()]] : []),
                ].map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-[11.5px] font-medium uppercase tracking-wide text-muted">{k}</dt>
                    <dd className="mt-1 text-[14px] font-semibold text-ink">{v}</dd>
                  </div>
                ))}
              </dl>

              {moreDetails.length > 0 && (
                <section className="flex flex-col gap-2">
                  <h3 className="text-[14px] font-semibold text-ink">More details</h3>
                  <dl className="grid grid-cols-1 gap-x-6 gap-y-2 rounded-lg border border-line bg-surface p-4 text-[13px] sm:grid-cols-2">
                    {moreDetails.map(([k, v]) => (
                      <div key={k} className="flex justify-between gap-4">
                        <dt className="text-muted">{labelOf(k)}</dt>
                        <dd className="min-w-0 break-words text-right font-medium text-ink">{shown(v)}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              )}
            </>
          )}

          {current && (selected.lead_id || current.linesError) && (
            <section className="flex flex-col gap-2">
              <h3 className="text-[14px] font-semibold text-ink">Lead credit information</h3>
              {current.linesError ? (
                <p className="text-[13px] text-danger">{current.linesError}</p>
              ) : !current.lines || current.lines.length === 0 ? (
                <p className="text-[13px] text-muted">No credit lines for this lead.</p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-line">
                  <table className="w-full min-w-[640px] text-left text-[13px]">
                    <thead className="bg-surface text-[12.5px] font-semibold text-muted">
                      <tr>
                        <th className="px-4 py-2.5">Reference</th>
                        <th className="px-4 py-2.5">Loan type</th>
                        <th className="px-4 py-2.5">Amount</th>
                        <th className="px-4 py-2.5">Purpose</th>
                        <th className="px-4 py-2.5">Created</th>
                      </tr>
                    </thead>
                    <tbody>
                      {current.lines.map((l) => (
                        <tr key={l.name} className="border-t border-line">
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono font-semibold text-ink">{l.name}</td>
                          <td className="px-4 py-2.5">{shown(l.loan_type)}</td>
                          <td className="whitespace-nowrap px-4 py-2.5">{formatEtb(l.loan_amount)}</td>
                          <td className="px-4 py-2.5">{shown(l.purpose_message)}</td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-muted">{formatWhen(l.creation)}{l.created_by ? ` · ${l.created_by}` : ""}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </Card>
        </div>
      )}

      <Banner tone="info">
        Assessment and approval occur at the partner bank. This view mirrors their status — the registry does not adjudicate credit.
      </Banner>
    </>
  );
}
