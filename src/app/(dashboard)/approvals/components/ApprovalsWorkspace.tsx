"use client";

import { Card } from "@/components/ui/Card";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageLoader } from "@/components/ui/PageLoader";
import { ApprovalDetail } from "./ApprovalDetail";
import { ApprovalQueue } from "./ApprovalQueue";
import { ReviewDecisionModal } from "./ReviewDecisionModal";
import { useApprovals } from "./useApprovals";

// Approvals queue: DA profile changes and Kebele assignments, on the Frappe Workflow APIs. The list is GET /approvals
// (Request Type and Status are its filters, paged by the server); the selected request's data and audit trail come from
// GET /approvals/{reference_doctype}/{reference_name}; approve / reject go to POST /approvals/action or bulk_action.
export function ApprovalsWorkspace() {
  const a = useApprovals();
  const { selected } = a;
  const approved = a.outcome?.tone === "success";

  if (a.loading) return <PageLoader label="Loading the approval queue…" />;
  if (a.loadError) {
    return (
      <Card className="shadow-card">
        <EmptyState tone="error" title="The approval queue could not be loaded" hint={a.loadError} actionLabel="Try again" onAction={a.reload} />
      </Card>
    );
  }

  return (
    <>
      {a.linkMissing && (
        <Banner tone="warning" onDismiss={a.dismissLinkMissing}>
          Request {a.linkMissing} could not be opened. It may be outside your area, or no longer exist.
        </Banner>
      )}
      {!a.canDecide && <Banner tone="info">You can review this queue, but only the Woreda supervisor or an administrator can decide a request.</Banner>}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[350px_1fr]">
        <ApprovalQueue
          tab={a.tab}
          onTabChange={a.setTab}
          statusFilter={a.statusFilter}
          onStatusFilterChange={a.setStatusFilter}
          list={a.list}
          listLoading={a.listLoading}
          page={a.page}
          pageSize={a.pageSize}
          total={a.total}
          onPageChange={a.setPage}
          onPageSizeChange={a.setPageSize}
          selectedId={a.selectedActionId}
          onSelect={a.setSelectedId}
          checked={a.checked}
          onToggle={a.toggle}
          onToggleAll={a.toggleAll}
          allChecked={a.allChecked}
          checkable={a.checkable}
          checkedInView={a.checkedInView}
          canDecide={a.canDecide && !a.deciding}
          onApprove={(ids) => void a.decide(ids, "approve", "")}
          onReject={(ids) => a.openReview(ids)}
        />

        {selected ? (
          <ApprovalDetail
            key={selected.id}
            request={selected}
            trail={a.selectedTrail}
            changes={a.selectedChanges}
            fields={a.selectedFields}
            note={a.notes[selected.id] ?? ""}
            onNoteChange={(value) => a.setNote(selected.id, value)}
            canDecide={a.canDecide && !a.deciding}
            onReview={() => a.openReview([selected.id], a.notes[selected.id] ?? "")}
            onApprove={() => void a.decide([selected.id], "approve", a.notes[selected.id]?.trim() ?? "")}
          />
        ) : a.detailLoading || a.listLoading ? (
          <Card className="shadow-card">
            <PageLoader label="Loading the request…" />
          </Card>
        ) : a.detailError ? (
          <Card className="shadow-card">
            <EmptyState tone="error" title="The request could not be loaded" hint={a.detailError} actionLabel="Try again" onAction={a.reload} />
          </Card>
        ) : (
          <Card className="shadow-card">
            <EmptyState title={a.statusFilter === "Open" ? "Queue is clear" : "No requests"} hint={a.statusFilter === "Open" ? "No profile changes, Kebele assignments or broadcasts are waiting for your decision." : "No requests match this tab and status."} />
          </Card>
        )}
      </div>

      <ReviewDecisionModal
        reviewIds={a.reviewIds}
        reason={a.reason}
        reasonError={a.reasonError}
        onReasonChange={a.changeReason}
        onClose={a.closeReview}
        onSubmit={a.submitReview}
      />

      {/* What the decision did, said in a dialog so it is not missed: approved or rejected, for a Supervisor and an Admin alike. */}
      <Modal
        isOpen={!!a.outcome}
        onClose={a.dismissOutcome}
        title={a.outcome?.title ?? ""}
        icon={
          <div className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border", approved ? "border-emerald-200 bg-emerald-50 text-brand-green" : "border-rose-200 bg-rose-50 text-rose-600")}>
            <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {approved ? <path d="M20 6 9 17l-5-5" /> : <path d="M18 6 6 18M6 6l12 12" />}
            </svg>
          </div>
        }
        footer={<Button variant="brand" onClick={a.dismissOutcome}>OK</Button>}
      >
        <p className="text-[14px] leading-relaxed text-ink">{a.outcome?.text}</p>
        {/* The requests the decision could not be taken on, each with why. */}
        {!!a.outcome?.failed?.length && (
          <ul className="mt-3 divide-y divide-line overflow-hidden rounded-lg border border-danger-border bg-danger-wash">
            {a.outcome.failed.map((f) => (
              <li key={f.name} className="px-3.5 py-2.5 text-[13px]">
                <span className="block font-semibold text-ink">{f.name}</span>
                <span className="block text-red-800">{f.reason}</span>
              </li>
            ))}
          </ul>
        )}
      </Modal>
    </>
  );
}
