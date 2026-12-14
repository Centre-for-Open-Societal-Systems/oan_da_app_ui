import type { ApprovalRequest, ApprovalRequestStatus, ApprovalTrailStep } from "@/features/agents";
import { formatAssignmentDate } from "@/features/assignments";
import { changeRows, isPendingChange, type ChangeRequest } from "@/features/profile";
import { PROFILE_CHANGE_DOCTYPE, type WorkflowAction, type WorkflowDocumentDetail } from "@/features/workflow";
import { ApiError } from "@/lib/api";

/** What the queue can do with a request: the workflow's Approve and Reject. */
export type Decision = "approve" | "reject";

/** What a decision did, told in a dialog: its heading and the line under it. */
export type Outcome = { tone: "success" | "info"; title: string; text: string };

/** Minimum length of the reason for a Reject. */
export const MIN_NOTE = 5;

/**
 * Backend request status → the queue's status chip. A Pending request is "Awaiting verification" only for the person
 * whose inbox it is in (`actionable`: it has an Open Workflow Action for them); for others it reads "Pending".
 */
function statusChip(r: ChangeRequest, actionable: boolean): ApprovalRequestStatus {
  if (isPendingChange(r.status)) return actionable ? "Awaiting verification" : "Pending";
  if (r.status === "Approved" || r.status === "Rejected" || r.status === "Cancelled") return r.status;
  return "Decided";
}

/** Only requests still awaiting verification can be selected or decided. */
export const isOpen = (r: ApprovalRequest) => r.status === "Awaiting verification";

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

/** What toApprovalRequest needs beside the request itself. */
export interface ProfileApprovalContext {
  /** The request has an Open Workflow Action in the signed-in user's inbox: they may approve or reject it now. */
  actionable?: boolean;
  /** DA-ID → the registry's full name (filled in lazily for the selected request); the DA-ID until it is known. */
  agentNames?: Record<string, string>;
  /** Names a coded value of a change (a specialisation or marital status code), see useChangeValueNames. */
  nameOf?: (property: string, value: unknown) => string | undefined;
}

/**
 * A DA Profile Change Request (GET /profile/change-requests) in the shape the queue and detail panel render. It is
 * approved or rejected through the Workflow APIs, like a Kebele assignment; its audit trail is the workflow history
 * once that is read (historyTrail), and the short trail built here until then.
 */
export function toApprovalRequest(r: ChangeRequest, { actionable = false, agentNames = {}, nameOf }: ProfileApprovalContext = {}): ApprovalRequest {
  const rows = changeRows(r, nameOf);
  // A request without a DA-ID (its user has no registry id yet) is named by who sent it, else by its portal User.
  const name = (r.da_id && agentNames[r.da_id]) || r.da_id || r.owner_name || r.user || "—";
  const status = statusChip(r, actionable);
  // One change reads as what happens: a row added or removed by its details, anything else as its new value.
  const one = rows.length === 1 ? rows[0] : null;
  const title = !one
    ? `${r.section ?? "Profile"} change — ${rows.map((c) => c.label).join(", ") || "no fields"}`
    : r.action === "add"
      ? `${one.label} added: ${one.to}`
      : r.action === "delete"
        ? `${one.label} removed${one.from === "—" ? "" : `: ${one.from}`}`
        : `${one.label} → ${one.to}`;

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
  // The action is told only when it is not a plain update: an added or removed family member, record or certificate.
  if (r.action && r.action !== "update") data.push({ label: "Change", value: String(r.action) });
  data.push({ label: "Section", value: r.section ?? "—" }, { label: "DA-ID", value: r.da_id ?? "—" }, { label: "Reason", value: r.reason ?? "—" });

  // Sent by the DA, or by a Supervisor asking for them (owner_name).
  const trail: ApprovalTrailStep[] = [{ label: "Submitted", detail: `by ${r.owner_name || name}`, at: formatDateTime(r.creation) }];
  if (!isPendingChange(r.status)) trail.push({ label: status, detail: String(r.status_label || r.status), at: formatDateTime(r.modified) });
  if (r.registry_sync_state && r.registry_sync_state !== "Not sent") {
    trail.push({
      label: r.registry_sync_state === "Accepted" ? "Sent to the DA Registry" : `DA Registry: ${r.registry_sync_state}`,
      detail: r.registry_error ?? (r.registry_reference ? `Registry reference ${r.registry_reference}` : "The change is now in the registry's own approval queue"),
      at: formatDateTime(r.applied_at ?? r.modified),
      registry: true,
    });
  }
  if (r.registry_approval) trail.push({ label: `Registry ${String(r.registry_approval).toLowerCase()}`, detail: "The DA Registry's own decision on the applied change", at: r.registry_approval === "Pending" ? "Current" : formatDateTime(r.modified), registry: true });
  if (isPendingChange(r.status)) trail.push({ label: actionable ? "Waiting for your decision" : "Waiting for a decision", detail: String(r.status_label || r.status), at: "Current", current: true });
  else trail[trail.length - 1].current = true;

  return {
    id: r.name,
    kind: "Profile change",
    title,
    // A change request row does not carry the DA's area: the queue row shows its section.
    place: r.section ?? "Profile",
    kebele: "",
    woreda: "",
    daId: r.da_id ?? undefined,
    submittedAt: formatDateTime(r.creation),
    submittedBy: { name, agentId: r.da_id ?? "—", initials: initialsOf(name) },
    status,
    data,
    trail,
    doctype: PROFILE_CHANGE_DOCTYPE,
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

/** The dialog shown after a decision on `count` requests (profile changes, Kebele assignments, or both). */
export function outcomeFor(decision: Decision, count: number): Outcome {
  const requests = count === 1 ? "1 request" : `${count} requests`;
  const noun = count === 1 ? "Request" : "Requests";
  return decision === "approve"
    ? { tone: "success", title: `${noun} approved`, text: `${requests} approved.` }
    : { tone: "info", title: `${noun} rejected`, text: `${requests} rejected. The reason is kept on ${count === 1 ? "it" : "each"} as a remark.` };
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
