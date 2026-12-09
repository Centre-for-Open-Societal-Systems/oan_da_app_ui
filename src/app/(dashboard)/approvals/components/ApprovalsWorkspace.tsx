"use client";

import { Card } from "@/components/ui/Card";
import { Banner } from "@/components/ui/Banner";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageLoader } from "@/components/ui/PageLoader";
import { ApprovalDetail } from "./ApprovalDetail";
import { ApprovalQueue } from "./ApprovalQueue";
import { ApprovedModal } from "./ApprovedModal";
import { ReviewDecisionModal } from "./ReviewDecisionModal";
import { useApprovals } from "./useApprovals";

// Approvals queue: DA profile changes, approved by the Woreda Supervisor (level 1) and then an OAN Administrator
// (level 2, which sends the change to the DA Registry): GET /profile/change-requests, POST .../{id}/decide. And Kebele
// assignments on the Frappe Workflow APIs: GET /approvals, details and audit trail from
// GET /approvals/{reference_doctype}/{reference_name}, approve / reject with POST /approvals/action or bulk_action.
export function ApprovalsWorkspace() {
  const a = useApprovals();
  const { selected } = a;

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
      {a.error && <Banner tone="error" onDismiss={a.dismissError}>{a.error}</Banner>}
      {a.sourceError && <Banner tone="warning">{a.sourceError}</Banner>}
      {a.outcome && <Banner tone={a.outcome.tone} onDismiss={a.dismissOutcome}>{a.outcome.text}</Banner>}
      {!a.canDecide && <Banner tone="info">You can review this queue, but only the Woreda supervisor or an administrator can decide a request.</Banner>}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[350px_1fr]">
        <ApprovalQueue
          tab={a.tab}
          onTabChange={a.setTab}
          statusFilter={a.statusFilter}
          onStatusFilterChange={a.setStatusFilter}
          list={a.list}
          page={a.page}
          pageSize={a.pageSize}
          total={a.total}
          onPageChange={a.setPage}
          onPageSizeChange={a.setPageSize}
          selectedId={selected?.id}
          onSelect={a.setSelectedId}
          checked={a.checked}
          onToggle={a.toggle}
          onToggleAll={a.toggleAll}
          allChecked={a.allChecked}
          checkableCount={a.checkable.length}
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
            trailNote={a.historyLoading ? "Loading the workflow history…" : a.historyError ? `Workflow history not available: ${a.historyError}` : null}
            note={a.notes[selected.id] ?? ""}
            onNoteChange={(value) => a.setNote(selected.id, value)}
            canDecide={a.canDecide && !a.deciding}
            onReview={() => a.openReview([selected.id], a.notes[selected.id] ?? "")}
            onApprove={() => void a.decide([selected.id], "approve", a.notes[selected.id]?.trim() ?? "")}
          />
        ) : (
          <Card className="shadow-card">
            <EmptyState title={a.list.length === 0 ? (a.statusFilter === "pending" ? "Queue is clear" : "No requests") : "Select a request"} hint={a.list.length === 0 ? (a.statusFilter === "pending" ? "No profile changes or Kebele assignments are waiting for your review." : "No requests match this status.") : "Choose a request from the queue to verify its data and audit trail."} />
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
        allowChanges={a.reviewAllowsChanges}
      />

      <ApprovedModal result={a.approved} onClose={a.closeApproved} />
    </>
  );
}
