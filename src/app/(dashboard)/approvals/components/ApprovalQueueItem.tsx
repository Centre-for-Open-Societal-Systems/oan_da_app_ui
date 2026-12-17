"use client";

import { Pill } from "@/components/ui/Pill";
import { Checkbox } from "@/components/ui/Checkbox";
import { cn } from "@/lib/utils";
import type { WorkflowAction } from "@/features/workflow";
import { ACTION_STATUS_TONE, formatDateTime } from "./approvals";

interface ApprovalQueueItemProps {
  /** A row of GET /approvals. */
  action: WorkflowAction;
  active: boolean;
  checked: boolean;
  /** False for a row that cannot be decided: not Open, or the user may only read the queue. */
  checkable: boolean;
  onToggle: () => void;
  onSelect: () => void;
}

// One request of the list, with the fields of GET /approvals: Application Number (reference_name), Status (status),
// Request Form (reference_doctype), Created By (owner_full_name) and Current Status (workflow_state).
export function ApprovalQueueItem({ action: a, active, checked, checkable, onToggle, onSelect }: ApprovalQueueItemProps) {
  const rows: [string, string][] = [
    ["Request Form", a.reference_doctype],
    ["Created By", a.owner_full_name || "—"],
    ["Current Status", a.workflow_state || "—"],
  ];
  return (
    <li className={cn("flex gap-3 px-4 py-3.5 transition-colors", active ? "bg-brand-tint" : "hover:bg-surface")}>
      <span className="pt-0.5">
        <Checkbox checked={checked} disabled={!checkable} onChange={onToggle} aria-label={`Select ${a.reference_name}`} />
      </span>
      <button type="button" onClick={onSelect} className="min-w-0 flex-1 text-left">
        <span className="flex items-start justify-between gap-2">
          <span className="min-w-0">
            <span className="block text-[11.5px] font-medium uppercase tracking-wide text-slate-600">Application Number</span>
            <span className="block break-all text-[14px] font-semibold leading-snug text-ink">{a.reference_name}</span>
          </span>
          <Pill tone={ACTION_STATUS_TONE[a.status] ?? "slate"} className="shrink-0">{a.status}</Pill>
        </span>
        <span className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12.5px]">
          {rows.map(([label, value]) => (
            <span key={label} className="contents">
              <span className="text-muted">{label}</span>
              <span className="min-w-0 break-words font-medium text-ink">{value}</span>
            </span>
          ))}
        </span>
        <span className="mt-1.5 block text-[12px] text-muted">{formatDateTime(a.creation?.replace(" ", "T"))}</span>
      </button>
    </li>
  );
}
