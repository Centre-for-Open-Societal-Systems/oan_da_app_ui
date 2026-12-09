import type { ApprovalRequest, ApprovalRequestStatus, ApprovalTrailStep } from "@/features/agents";
import { formatAssignmentDate } from "@/features/assignments";
import { changeRows, type ChangeRequest, type ChangeRequestDecision } from "@/features/profile";
import type { WorkflowAction, WorkflowDocumentDetail } from "@/features/workflow";
import { ApiError } from "@/lib/api";

export type Decision = "approve" | "changes" | "reject";

export type Outcome = { tone: "success" | "warning" | "info"; text: string };

/** Minimum reviewer note length for Reject / Request changes (the backend refuses shorter notes). */
export const MIN_NOTE = 5;

/** What POST /profile/change-requests/{id}/decide expects for each button. */
export const DECISION_API: Record<Decision, ChangeRequestDecision> = {
  approve: "Approve",
  changes: "Request changes",
  reject: "Reject",
};

/**
 * Backend request status → the queue's status chip. A request waiting at a level is "Awaiting verification" only for
 * the person who may decide it there (can_decide); for others it reads who it is waiting for. Sent to registry,
 * Applied and Registry failed were all approved here (the audit trail tells the registry's part).
 */
function statusChip(r: ChangeRequest): ApprovalRequestStatus {
  switch (r.status) {
    case "Pending Supervisor":
      return r.can_decide ? "Awaiting verification" : "With Supervisor";
    case "Pending Administrator":
      return r.can_decide ? "Awaiting verification" : "With Administrator";
    case "Sent to registry":
    case "Applied":
    case "Registry failed":
      return "Approved";
    case "Rejected":
      return "Rejected";
    case "Changes requested":
      return "Changes requested";
    default:
      return "Cancelled";
  }
}

/** How a level ended, from the request's state after it. */
const levelOutcome = (r: ChangeRequest, level: 1 | 2): string => {
  const decidedLater = level === 1 && !!r.l2_at;
  if (decidedLater || r.status === "Pending Administrator" || r.status === "Sent to registry" || r.status === "Applied" || r.status === "Registry failed") return "Approved";
  return String(r.status);
};

/** Only requests still awaiting verification can be selected or decided. */
export const isOpen = (r: ApprovalRequest) => r.status === "Awaiting verification";

/** Whether the review dialog may offer "Request changes" for every one of these requests. */
export const allowsChanges = (requests: ApprovalRequest[]) =>
  requests.length > 0 && requests.every((r) => r.source !== "workflow" && (!r.allowedDecisions || r.allowedDecisions.includes("Request changes")));

export const formatDateTime = (iso: string | null | undefined): string => {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
};

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("") || "DA";

/**
 * A DA Profile Change Request (GET /profile/change-requests) in the shape the queue and detail panel render.
 * `areaNames` maps area-master codes to names; `agentNames` maps a DA-ID to the registry's full name (filled in
 * lazily for the selected request). Both fall back to the code / DA-ID until they are known.
 */
export function toApprovalRequest(r: ChangeRequest, areaNames: Record<string, string> = {}, agentNames: Record<string, string> = {}): ApprovalRequest {
  const rows = changeRows(r);
  const woredaName = r.woreda_name || (r.woreda ? (areaNames[r.woreda] ?? r.woreda) : "—");
  const name = r.da_name || (r.da_id && agentNames[r.da_id]) || r.da_id || r.requested_by || "—";
  const status = statusChip(r);
  const title = rows.length === 1 ? `${rows[0].label} → ${rows[0].to}` : `${r.section ?? "Profile"} change — ${rows.map((c) => c.label).join(", ") || "no fields"}`;

  const data: ApprovalRequest["data"] =
    rows.length === 1
      ? [
          { label: "Field changed", value: rows[0].label },
          { label: "Previous value", value: rows[0].from },
          { label: "New value", value: rows[0].to },
        ]
      : rows.flatMap((c) => [
          { label: `${c.label} (current)`, value: c.from },
          { label: `${c.label} (requested)`, value: c.to },
        ]);
  data.push({ label: "Section", value: r.section ?? "—" }, { label: "DA-ID", value: r.da_id ?? "—" }, { label: "Reason", value: r.reason ?? "—" });

  const by = r.requested_by_name || r.requested_by || name;
  const trail: ApprovalTrailStep[] = [{ label: "Submitted", detail: `by ${by}`, at: formatDateTime(r.creation) }];
  const note = (text: string | null | undefined) => (text ? ` · ${text}` : "");
  if (r.l1_at) trail.push({ label: `Supervisor: ${levelOutcome(r, 1)}`, detail: `by ${r.l1_by_name || r.l1_by || "the Woreda supervisor"}${note(r.l1_note)}`, at: formatDateTime(r.l1_at) });
  if (r.l2_at) trail.push({ label: `Administrator: ${levelOutcome(r, 2)}`, detail: `by ${r.l2_by_name || r.l2_by || "the OAN Administrator"}${note(r.l2_note)}`, at: formatDateTime(r.l2_at) });
  // A request from before the two levels carries one decision only.
  if (!r.l1_at && !r.l2_at && r.decided_at) trail.push({ label: String(r.status === "Applied" ? "Approved" : r.status), detail: `by ${r.approver ?? "supervisor"}${note(r.decision_note)}`, at: formatDateTime(r.decided_at) });
  if (r.registry_sync_state && r.registry_sync_state !== "Not sent") {
    trail.push({
      label: r.registry_sync_state === "Accepted" ? "Sent to the DA Registry" : `DA Registry: ${r.registry_sync_state}`,
      detail: r.registry_error ?? (r.registry_reference ? `Registry reference ${r.registry_reference}` : "The change is now in the registry's own approval queue"),
      at: formatDateTime(r.applied_at ?? r.modified),
      registry: true,
    });
  }
  if (r.registry_approval) trail.push({ label: `Registry ${String(r.registry_approval).toLowerCase()}`, detail: "The DA Registry's own decision on the applied change", at: r.registry_approval === "Pending" ? "Current" : formatDateTime(r.modified), registry: true });
  if (r.status === "Pending Supervisor") trail.push({ label: "Waiting for the Supervisor", detail: `Woreda supervisor · ${woredaName}`, at: "Current", current: true });
  else if (r.status === "Pending Administrator") trail.push({ label: "Waiting for the Administrator", detail: "OAN Administrator (second approval)", at: "Current", current: true });
  else trail[trail.length - 1].current = true;

  return {
    id: r.name,
    kind: "Profile change",
    title,
    place: woredaName,
    kebele: "",
    woreda: `${woredaName} woreda`,
    woredaCode: r.woreda ?? undefined,
    daId: r.da_id,
    submittedAt: formatDateTime(r.creation),
    submittedBy: { name, agentId: r.da_id ?? "—", initials: initialsOf(name) },
    status,
    data,
    trail,
    ...(r.allowed_decisions ? { allowedDecisions: r.allowed_decisions } : {}),
  };
}

/** A text field of a workflow document (GET /approvals/{doctype}/{name} `document`), or null. */
const docText = (doc: Record<string, unknown> | undefined, field: string): string | null => {
  const value = doc?.[field];
  return typeof value === "string" && value.trim() ? value.trim() : null;
};

/**
 * A Kebele assignment waiting in the approvals inbox (a GET /approvals Workflow Action) in the queue's shape. Its
 * details (DA, Kebele, Woreda, effective date, geofence) come from the document of GET /approvals/{doctype}/{name}
 * (`doc`) once it is read; until then the row shows the action's own fields. `agentNames` maps a DA-ID to the
 * registry's full name: the Agent is shown by name, never by the document's internal `user` id.
 */
export function toAssignmentApproval(action: WorkflowAction, doc: Record<string, unknown> | undefined, areaNames: Record<string, string> = {}, agentNames: Record<string, string> = {}): ApprovalRequest {
  const name = (code: string | null) => (code ? (areaNames[code] ?? code) : "—");
  const daId = docText(doc, "da_id")?.toUpperCase() ?? null;
  const kebeleCode = docText(doc, "kebele");
  const woredaCode = docText(doc, "woreda");
  const kebele = name(kebeleCode);
  const woredaName = name(woredaCode);
  const agent = (daId && agentNames[daId]) || daId || "—";
  const by = action.owner_full_name || action.owner || "—";
  const state = docText(doc, "workflow_state") ?? action.workflow_state ?? "Awaiting approval";
  const open = action.status === "Open";
  // A finished action (Administrator, "All") does not say how it ended; an Effective assignment was approved.
  const status: ApprovalRequest["status"] = open ? "Awaiting verification" : docText(doc, "state") === "Effective" ? "Approved" : "Decided";
  const decidedBy = action.completed_by ? `by ${action.completed_by}${action.completed_by_role ? ` (${action.completed_by_role})` : ""}` : "Decided";
  return {
    id: action.reference_name,
    kind: "Assignment",
    title: doc && kebeleCode ? `Kebele assignment — ${kebele} → ${daId ?? agent}` : `Kebele assignment ${action.reference_name}`,
    place: kebeleCode ? kebele : state,
    kebele,
    woreda: `${woredaName} woreda`,
    woredaCode: woredaCode ?? undefined,
    daId: daId ?? undefined,
    submittedAt: formatDateTime(action.creation),
    submittedBy: { name: by, agentId: daId ?? "—", initials: initialsOf(by) },
    status,
    data: [
      { label: "DA-ID", value: daId ?? "—" },
      { label: "Agent", value: agent },
      { label: "Kebele", value: kebele },
      { label: "Woreda", value: woredaName },
      { label: "Effective date", value: formatAssignmentDate(docText(doc, "effective_date")) },
      { label: "Geofence", value: docText(doc, "geofence_result") ?? "—" },
      { label: "Workflow state", value: state },
      { label: "Assignment", value: action.reference_name },
    ],
    trail: open
      ? [
          { label: "Submitted", detail: `by ${by}`, at: formatDateTime(action.creation) },
          { label: state, detail: "Waiting for your approval", at: "Current", current: true },
        ]
      : [
          { label: "Submitted", detail: `by ${by}`, at: formatDateTime(action.creation) },
          { label: status === "Approved" ? "Approved" : "Decided", detail: decidedBy, at: formatDateTime(action.modified), current: true },
        ],
    source: "workflow",
    doctype: action.reference_doctype,
  };
}

/**
 * The audit trail from the document's workflow history (GET /approvals/{doctype}/{name}), oldest first: each state
 * change and each remark with who and when. A profile change keeps its DA Registry steps after it; while the caller
 * can still act, the trail ends on that step. Null when the history is empty (the request's own trail stays).
 */
export function historyTrail(request: ApprovalRequest, detail: WorkflowDocumentDetail): ApprovalTrailStep[] | null {
  if (detail.history.length === 0) return null;
  const steps: ApprovalTrailStep[] = detail.history.map((h) => {
    const who = h.by_full_name || h.by || "—";
    return h.type === "Workflow"
      ? { label: h.content || "State changed", detail: `by ${who}`, at: formatDateTime(h.at) }
      : { label: "Remark", detail: `${h.content} — ${who}`, at: formatDateTime(h.at) };
  });
  steps.push(...request.trail.filter((s) => s.registry).map((s) => ({ ...s, current: false })));
  if (isOpen(request) && detail.actions.length > 0) {
    steps.push({ label: `Waiting for your decision`, detail: `${detail.workflow_state ?? "Pending"} · ${detail.actions.join(" or ")}`, at: "Current", current: true });
  } else {
    steps[steps.length - 1] = { ...steps[steps.length - 1], current: true };
  }
  return steps;
}

/**
 * What an approval achieved. A first (Supervisor) approval passes the request on to an OAN Administrator; a second one
 * sends it to the DA Registry, and a registry failure comes back on the request (Registry failed), not as a failed call.
 */
export interface ApprovalResult {
  /** Approved at level 1: now waiting for an OAN Administrator. */
  forwarded: number;
  sent: number;
  failed: { id: string; error: string }[];
}

export function approvalResult(approved: ChangeRequest[]): ApprovalResult {
  const forwarded = approved.filter((r) => r.status === "Pending Administrator").length;
  const failed = approved.filter((r) => r.status === "Registry failed");
  return {
    forwarded,
    sent: approved.length - forwarded - failed.length,
    failed: failed.map((r) => ({ id: r.name, error: String(r.registry_error ?? "The DA Registry did not apply the change.") })),
  };
}

/** Banner shown after a request-changes / reject decision. */
export function outcomeFor(decision: "changes" | "reject", ids: string[]): Outcome {
  const count = ids.length === 1 ? "1 request" : `${ids.length} requests`;
  return decision === "changes"
    ? { tone: "warning", text: `Changes requested — ${count} sent back to the agent with your note.` }
    : { tone: "info", text: `${count} rejected. The record and its audit trail are retained.` };
}

/** What the queue says when a decision is refused: the backend names the rule (outside your Woreda, own request, already decided). */
export function describeDecisionError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return "Your session has ended. Sign in again.";
    if (err.status === 403) return err.message || "You are not allowed to decide this request.";
    return err.message;
  }
  return err instanceof Error ? err.message : "The decision could not be saved.";
}
