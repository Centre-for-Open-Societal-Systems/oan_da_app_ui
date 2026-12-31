import type { PillTone } from "@/components/ui/Pill";
import type { ApprovalRequest, ApprovalRequestStatus, ApprovalTrailStep } from "@/features/agents";
import { formatAssignmentDate } from "@/features/assignments";
import { changeRows, isPendingChange, requestAction, requestSection, type ChangeRequest } from "@/features/profile";
import { PROFILE_CHANGE_DOCTYPE, type WorkflowAction, type WorkflowDocumentDetail } from "@/features/workflow";
import { ApiError } from "@/lib/api";

/** What the queue can do with a request: the workflow's Approve and Reject. */
export type Decision = "approve" | "reject";

/** A request a decision could not be taken on, with why. */
export interface FailedDecision {
  name: string;
  reason: string;
}

/**
 * What a decision did, told in a dialog: its heading, the line under it and the requests it could not be taken on.
 * `tone` "error" when it was taken on none.
 */
export type Outcome = { tone: "success" | "info" | "error"; title: string; text: string; failed?: FailedDecision[] };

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
  // The section and the action: on the request itself, or (a request of several sections) on its groups.
  const section = requestSection(r);
  const action = requestAction(r);
  // A request without a DA-ID (its user has no registry id yet) is named by who sent it, else by its portal User.
  const name = (r.da_id && agentNames[r.da_id]) || r.da_id || r.owner_name || r.user || "—";
  const status = statusChip(r, actionable);
  // One change reads as what happens: a row added or removed by its details, anything else as its new value.
  const one = rows.length === 1 ? rows[0] : null;
  const title = !one
    ? `${section ?? "Profile"} change — ${rows.map((c) => c.label).join(", ") || "no fields"}`
    : action === "add"
      ? `${one.label} added: ${one.to}`
      : action === "delete"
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
  if (action && action !== "update") data.push({ label: "Change", value: action });
  data.push({ label: "Section", value: section ?? "—" }, { label: "DA-ID", value: r.da_id ?? "—" }, { label: "Reason", value: r.reason ?? "—" });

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
    place: section ?? "Profile",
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

/** A change item's value as the document stores it: a list row (family member, record) is kept as JSON text. */
const itemValue = (value: unknown): unknown => {
  if (typeof value !== "string" || !/^\s*[[{]/.test(value)) return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
};

/**
 * The profile change request of a workflow document (GET /approvals/DA Profile Change Request/{name} `document`), in
 * the shape of a GET /profile/change-requests row: its `change_items` rows become the `changes`.
 */
export function profileChangeFromDocument(name: string, doc: Record<string, unknown>): ChangeRequest {
  const items = Array.isArray(doc.change_items) ? (doc.change_items as Record<string, unknown>[]) : [];
  // A request of several sections names the section and the action on each item, not on the document.
  const named = (key: string) => [...new Set(items.map((i) => i[key]).filter((v): v is string => typeof v === "string" && !!v))];
  return {
    ...doc,
    name,
    section: typeof doc.section === "string" && doc.section ? doc.section : named("section").join(", ") || undefined,
    action: typeof doc.action === "string" && doc.action ? doc.action : named("action")[0],
    status: typeof doc.status === "string" ? doc.status : "Pending",
    changes: items.map((i) => ({ property: String(i.property ?? ""), old: itemValue(i.original_value), new: itemValue(i.new_value) })),
  } as ChangeRequest;
}

/** The chip of a Workflow Action's status: Open waits for a decision, Completed has one. */
export const ACTION_STATUS_TONE: Record<string, PillTone> = { Open: "amber", Completed: "green" };

/** The file a photo or certificate change carries on one side, for its View button. */
export interface ChangeFile {
  name: string;
  /** The file in the DA Registry's document store. */
  documentId?: string;
  /** The photo the record holds now: a request names it without an id ("Current photo"). */
  currentPhoto?: boolean;
  /** A profile photo: an image, whatever its name or link says. */
  photo?: boolean;
}

/** One line of the "Values changed" table: a value before and after, and the file of each side. */
export interface ValueLine {
  property: string;
  from: string;
  to: string;
  fromFile?: ChangeFile;
  toFile?: ChangeFile;
}

/**
 * One change of the "Values changed" table. A list row (a family member, an education record, a certificate) also has
 * `rows`: its details one per line, shown under the property as a group, with what happened to it (`action`).
 */
export interface ValueChange extends ValueLine {
  rows?: ValueLine[];
  action?: "added" | "removed" | "updated";
}

/** The details of a list row shown one per line, in this order; the ids the backend finds the row by are left out. */
const LIST_FIELDS: Record<string, { key: string; label: string; kind?: "code" | "date" | "file" }[]> = {
  family: [
    { key: "name", label: "Name" },
    { key: "relationship", label: "Relationship", kind: "code" },
    { key: "date_of_birth", label: "Date of birth", kind: "date" },
  ],
  record: [
    { key: "education_level", label: "Education level", kind: "code" },
    { key: "passout_year", label: "Passout year" },
  ],
  certificates: [
    { key: "title", label: "Title" },
    { key: "issuer", label: "Issuer" },
    { key: "issued_on", label: "Issued on", kind: "date" },
    { key: "expires_on", label: "Expires on", kind: "date" },
    { key: "name", label: "File", kind: "file" },
  ],
};

const asRow = (value: unknown): Record<string, unknown> | null => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null);

/** "1990-03-12" as "12 Mar 1990"; anything else as sent. */
const dateOnly = (iso: string) => {
  const d = /^\d{4}-\d{2}-\d{2}/.test(iso) ? new Date(`${iso.slice(0, 10)}T00:00:00`) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : iso;
};

/** The details of a list row as lines, old beside new; null for a property that is no list row. */
function listLines(property: string, old: unknown, next: unknown, nameOf: NonNullable<ProfileApprovalContext["nameOf"]>): ValueLine[] | null {
  const fields = LIST_FIELDS[property.split(":")[0]];
  const before = asRow(old);
  const after = asRow(next);
  if (!fields || (!before && !after)) return null;
  const lines: ValueLine[] = [];
  for (const f of fields) {
    const shown = (row: Record<string, unknown> | null) => {
      const raw = row?.[f.key];
      const text = typeof raw === "string" ? raw.trim() : typeof raw === "number" ? String(raw) : "";
      if (!text) return "—";
      return f.kind === "code" ? nameOf(f.key, text) || text : f.kind === "date" ? dateOnly(text) : text;
    };
    const from = shown(before);
    const to = shown(after);
    if (from === "—" && to === "—") continue;
    lines.push({
      property: f.label,
      from,
      to,
      ...(f.kind === "file" ? { fromFile: changeFile(property, old, "old"), toFile: changeFile(property, next, "new") } : {}),
    });
  }
  return lines.length ? lines : null;
}

/** The properties whose value is a file: the profile photo and a certificate ("certificates:<record id>"). */
const FILE_PROPERTIES = new Set(["photo", "certificates"]);

function changeFile(property: string, value: unknown, side: "old" | "new"): ChangeFile | undefined {
  const list = property.split(":")[0];
  if (!FILE_PROPERTIES.has(list) || !value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const row = value as Record<string, unknown>;
  const text = (key: string) => (typeof row[key] === "string" && row[key].trim() ? row[key].trim() : "");
  const name = text("name") || text("file_name") || text("title") || (list === "photo" ? "Profile photo" : "Certificate");
  const photo = list === "photo" ? { photo: true } : {};
  if (text("document_id")) return { name, documentId: text("document_id"), ...photo };
  return list === "photo" && side === "old" ? { name, currentPhoto: true, ...photo } : undefined;
}

/** The values a profile change request asks to change, named as the portal names them; none for any other document. */
export function valueChanges(detail: WorkflowDocumentDetail, nameOf?: ProfileApprovalContext["nameOf"]): ValueChange[] {
  if (detail.reference_doctype !== PROFILE_CHANGE_DOCTYPE) return [];
  const request = profileChangeFromDocument(detail.reference_name, detail.document);
  const raw = request.changes ?? [];
  return changeRows(request, nameOf).map((c, i) => {
    const change = raw[i];
    const line: ValueChange = {
      property: c.label,
      from: c.from,
      to: c.to,
      fromFile: change ? changeFile(change.property, change.old, "old") : undefined,
      toFile: change ? changeFile(change.property, change.new, "new") : undefined,
    };
    const rows = change ? listLines(change.property, change.old, change.new, nameOf ?? (() => undefined)) : null;
    if (!rows || !change) return line;
    // A list row is opened into its details: added when it had no value before, removed when it has none after.
    return { ...line, rows, action: !asRow(change.old) ? "added" : !asRow(change.new) ? "removed" : "updated" };
  });
}

/** The rows of a profile change's submitted data that are not its changes (those are the "Values changed" table). */
const PROFILE_DETAIL_LABELS = new Set(["Change", "Section", "DA-ID", "Reason"]);

/**
 * The "Submitted data" of the detail panel: what a reviewer needs beside the changed values. A profile change shows
 * its section, DA-ID and reason (and the action when it adds or removes a row); a Kebele assignment all its rows.
 */
export const submittedData = (request: ApprovalRequest): ApprovalRequest["data"] =>
  request.doctype === PROFILE_CHANGE_DOCTYPE ? request.data.filter((row) => PROFILE_DETAIL_LABELS.has(row.label)) : request.data;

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

const BROADCAST_AREA_LEVELS = [
  ["kebele", "Kebele"],
  ["woreda", "Woreda"],
  ["zone", "Zone"],
  ["region", "Region"],
] as const;
const BROADCAST_CHANNELS = [
  ["in_app", "In-app"],
  ["sms", "SMS"],
  ["telegram", "Telegram"],
] as const;

/**
 * A DA's broadcast waiting for the Supervisor (a GET /approvals Workflow Action on a DA Broadcast) in the queue's
 * shape. What it says and where it goes come from the document of GET /approvals/{doctype}/{name} (`doc`) once it is
 * read. Approving does not send it: the DA, the Supervisor or an Admin sends it from the Broadcast page afterwards.
 */
export function toBroadcastApproval(action: WorkflowAction, doc: Record<string, unknown> | undefined, areaNames: Record<string, string> = {}): ApprovalRequest {
  const name = (code: string | null) => (code ? (areaNames[code] ?? code) : "—");
  const title = docText(doc, "title");
  // The lowest level filled is where it goes; none is every Region.
  const level = BROADCAST_AREA_LEVELS.find(([field]) => docText(doc, field));
  const area = level ? `${name(docText(doc, level[0]))} ${level[1]}` : "Every Region";
  const woredaCode = docText(doc, "woreda");
  const channels = BROADCAST_CHANNELS.filter(([field]) => Number(doc?.[field]) === 1).map(([, label]) => label);
  const files = Array.isArray(doc?.evidence) ? doc.evidence.length : 0;
  const by = action.owner_full_name || action.owner || "—";
  const state = docText(doc, "approval_status") ?? action.workflow_state ?? "Pending";
  const open = action.status === "Open";
  const status: ApprovalRequest["status"] = open ? "Awaiting verification" : state === "Approved" || state === "Rejected" ? state : "Decided";
  const decidedBy = action.completed_by ? `by ${action.completed_by}${action.completed_by_role ? ` (${action.completed_by_role})` : ""}` : "Decided";
  return {
    id: action.reference_name,
    kind: "Broadcast",
    title: title ? `Broadcast — ${title}` : `Broadcast ${action.reference_name}`,
    place: doc ? area : state,
    kebele: name(docText(doc, "kebele")),
    woreda: woredaCode ? `${name(woredaCode)} woreda` : "",
    woredaCode: woredaCode ?? undefined,
    submittedAt: formatDateTime(action.creation),
    submittedBy: { name: by, agentId: "—", initials: initialsOf(by) },
    status,
    data: [
      { label: "Title", value: title ?? "—" },
      { label: "Message", value: docText(doc, "body") ?? "—" },
      { label: "Recipients", value: docText(doc, "recipient_group") ?? "—" },
      { label: "Area", value: doc ? area : "—" },
      { label: "Channels", value: channels.join(", ") || "—" },
      { label: "Signal source", value: docText(doc, "source") ?? "—" },
      { label: "Evidence", value: files ? `${files} file${files === 1 ? "" : "s"}` : "None" },
      { label: "Approval", value: state },
      { label: "Broadcast", value: action.reference_name },
    ],
    trail: open
      ? [
          { label: "Submitted", detail: `by ${by}`, at: formatDateTime(action.creation) },
          { label: state, detail: "Waiting for your approval", at: "Current", current: true },
        ]
      : [
          { label: "Submitted", detail: `by ${by}`, at: formatDateTime(action.creation) },
          { label: status === "Decided" ? "Decided" : status, detail: decidedBy, at: formatDateTime(action.modified), current: true },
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

/**
 * Why a request of a bulk decision failed, as a reader's line. The backend sends the exception as it is
 * ("PermissionError", or "[DA Profile Change Request, DA-PCR-…]: action" when the workflow offers the caller no such
 * action on the request).
 */
export function decisionFailureReason(raw: string | null | undefined): string {
  const text = (raw ?? "").replace(/^\[[^\]]*\]:\s*/, "").trim();
  if (/permission/i.test(text)) return "You are not allowed to decide this request.";
  if (!text || /^action$/i.test(text)) return "This request cannot be decided by you at its current stage.";
  return text;
}

/**
 * The dialog after a decision: how many requests it was taken on, and those it could not be taken on with their
 * reasons, so a part-failed bulk decision is told in one place.
 */
export function decisionOutcome(decision: Decision, done: number, failed: FailedDecision[]): Outcome {
  if (failed.length === 0) return outcomeFor(decision, done);
  const verb = decision === "approve" ? "approved" : "rejected";
  const count = (n: number) => (n === 1 ? "1 request" : `${n} requests`);
  if (done === 0) {
    return { tone: "error", title: `${failed.length === 1 ? "Request" : "Requests"} not ${verb}`, text: `${count(failed.length)} could not be ${verb}.`, failed };
  }
  return { ...outcomeFor(decision, done), title: `${done} ${verb}, ${failed.length} not ${verb}`, text: `${count(done)} ${verb}. ${count(failed.length)} could not be ${verb}:`, failed };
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
