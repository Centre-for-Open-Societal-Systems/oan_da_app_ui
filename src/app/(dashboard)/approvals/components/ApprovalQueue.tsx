"use client";

import { Card } from "@/components/ui/Card";
import { Checkbox } from "@/components/ui/Checkbox";
import { Dropdown } from "@/components/ui/Dropdown";
import { EmptyState } from "@/components/ui/EmptyState";
import { Spinner } from "@/components/ui/Spinner";
import { TablePagination } from "@/components/ui/TablePagination";
import { cn } from "@/lib/utils";
import { APPROVAL_TABS, type ApprovalTab } from "@/features/agents";
import type { WorkflowAction, WorkflowActionStatus } from "@/features/workflow";
import { ApprovalQueueItem } from "./ApprovalQueueItem";
import { APPROVAL_STATUS_FILTERS } from "./useApprovals";

interface ApprovalQueueProps {
  tab: ApprovalTab;
  onTabChange: (tab: ApprovalTab) => void;
  statusFilter: WorkflowActionStatus;
  onStatusFilterChange: (status: WorkflowActionStatus) => void;
  /** The rows of the current page (GET /approvals). */
  list: WorkflowAction[];
  /** The page is being read. */
  listLoading: boolean;
  page: number;
  pageSize: number;
  /** Rows across all pages for the tab and status (the API's total). */
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  /** The Workflow Action id of the row shown beside the list. */
  selectedId: string | undefined;
  onSelect: (id: string) => void;
  /** Checked documents, by reference_name. */
  checked: Set<string>;
  onToggle: (id: string) => void;
  onToggleAll: () => void;
  allChecked: boolean;
  /** The rows of the page that can be decided, each document once. */
  checkable: WorkflowAction[];
  checkedInView: WorkflowAction[];
  /** False while a decision is being saved or for a role that may only read the queue. */
  canDecide: boolean;
  onApprove: (ids: string[]) => void;
  onReject: (ids: string[]) => void;
}

// Queue: bulk actions, the Request Type tabs, the Status filter, the request list and its pages (server paging).
export function ApprovalQueue({
  tab,
  onTabChange,
  statusFilter,
  onStatusFilterChange,
  list,
  listLoading,
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
  selectedId,
  onSelect,
  checked,
  onToggle,
  onToggleAll,
  allChecked,
  checkable,
  checkedInView,
  canDecide,
  onApprove,
  onReject,
}: ApprovalQueueProps) {
  const ids = checkedInView.map((a) => a.reference_name);
  const canCheck = new Set(checkable.map((a) => a.name));
  const bulkDisabled = checkedInView.length === 0 || !canDecide;
  return (
    <Card className="flex flex-col overflow-hidden p-0 shadow-card">
      {/* Bulk actions */}
      <div className="flex items-center justify-between gap-2 px-4 py-3">
        <label className="flex items-center gap-2.5 text-[13px] font-semibold text-brand-green">
          <Checkbox checked={allChecked} disabled={checkable.length === 0} aria-label="Select all open requests" onChange={onToggleAll} />
          <span className={cn(checkedInView.length === 0 && "text-muted")}>{checkedInView.length} selected</span>
        </label>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={bulkDisabled}
            onClick={() => onApprove(ids)}
            className="h-8 rounded-md bg-brand-green px-3 text-[12.5px] font-semibold text-white transition-colors hover:bg-brand-green-dark disabled:cursor-not-allowed disabled:opacity-50"
          >
            Approve
          </button>
          <button
            type="button"
            disabled={bulkDisabled}
            onClick={() => onReject(ids)}
            className="h-8 rounded-md border border-danger bg-white px-3 text-[12.5px] font-semibold text-danger transition-colors hover:bg-danger-wash disabled:cursor-not-allowed disabled:opacity-50"
          >
            Reject
          </button>
        </div>
      </div>

      {/* Request Type */}
      <div role="tablist" className="flex flex-wrap border-y border-line">
        {APPROVAL_TABS.map((t) => {
          const active = t.key === tab;
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onTabChange(t.key)}
              className={cn(
                "shrink-0 whitespace-nowrap px-4 py-3.5 text-[14px] font-medium transition-colors",
                active ? "-mb-px border-b-2 border-brand-green bg-brand-wash text-brand-green" : "text-ink-soft hover:text-ink",
              )}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Status: Open (default), Completed or All. */}
      <div className="flex items-center justify-between gap-2 px-4 py-2.5">
        <label htmlFor="approval-status" className="text-[13px] font-medium text-ink-soft">Status</label>
        <Dropdown
          id="approval-status"
          className="w-[190px]"
          value={statusFilter}
          onChange={(v) => onStatusFilterChange(v as WorkflowActionStatus)}
          options={APPROVAL_STATUS_FILTERS}
          align="right"
        />
      </div>

      {listLoading ? (
        <p className="flex items-center justify-center gap-2 border-t border-line px-4 py-10 text-[13px] text-muted">
          <Spinner className="h-4 w-4" /> Loading requests…
        </p>
      ) : list.length === 0 ? (
        <EmptyState
          title={statusFilter === "Open" ? "Queue is clear" : "No requests"}
          hint={statusFilter === "Open" ? "No request is waiting for your decision in this tab." : "No requests match this tab and status."}
        />
      ) : (
        <ul className="divide-y divide-line border-t border-line">
          {list.map((a) => (
            <ApprovalQueueItem
              key={a.name}
              action={a}
              active={selectedId === a.name}
              checked={canCheck.has(a.name) && checked.has(a.reference_name)}
              checkable={canCheck.has(a.name)}
              onToggle={() => onToggle(a.reference_name)}
              onSelect={() => onSelect(a.name)}
            />
          ))}
        </ul>
      )}
      {total > 0 && !listLoading && (
        <TablePagination page={page} pageSize={pageSize} total={total} itemLabel="requests" stacked onPageChange={onPageChange} onPageSizeChange={onPageSizeChange} />
      )}
    </Card>
  );
}
