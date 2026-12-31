import { authRequest } from "@/features/auth";
import { queryString } from "@/lib/query";

// The approvals inbox: Frappe Workflow Actions waiting on the caller (backend docs/workflow-actions-integration.md,
// Postman postman/Workflow). Today the DA Profile Change Request, the DA Kebele Assignment and the DA Broadcast have a
// Workflow.

/** The DA Profile Change Request doctype, as `reference_doctype`. */
export const PROFILE_CHANGE_DOCTYPE = "DA Profile Change Request";

/** The DA Kebele Assignment doctype, as `reference_doctype`. */
export const KEBELE_ASSIGNMENT_DOCTYPE = "DA Kebele Assignment";

/** The DA Broadcast doctype, as `reference_doctype`: a DA's broadcast waits for the Supervisor's approval. */
export const BROADCAST_DOCTYPE = "DA Broadcast";

/** One row of GET /approvals: the Workflow Action's own fields only. */
export interface WorkflowAction {
  /** The Workflow Action id. */
  name: string;
  reference_doctype: string;
  /** The document waiting for an action, e.g. "DA-KAS-2026-0000001". */
  reference_name: string;
  /** The document's state when the action was created (the badge). */
  workflow_state: string | null;
  /** "Open", or "Completed" once someone acted. */
  status: string;
  completed_by?: string | null;
  completed_by_role?: string | null;
  /** The user whose save created the action (usually who submitted or last moved the document). */
  owner?: string | null;
  owner_full_name?: string | null;
  creation: string | null;
  modified?: string | null;
}

export type WorkflowDecision = "approve" | "reject";

/** One document a decision is applied to. */
export interface WorkflowDocument {
  reference_doctype: string;
  reference_name: string;
}

/** The answer of POST /approvals/action, and one `succeeded` row of the bulk call. */
export interface WorkflowActionResult extends WorkflowDocument {
  action: string;
  /** The document's state after the action. */
  workflow_state: string | null;
  remark?: string | null;
}

export interface WorkflowBulkResult {
  succeeded: WorkflowActionResult[];
  failed: (WorkflowDocument & { error: string; code?: string | null })[];
  summary: { total: number; succeeded: number; failed: number };
}

/** One entry of a document's history, oldest first: a state change ("Workflow", content = the new state) or a remark ("Comment"). */
export interface WorkflowHistoryEntry {
  type: "Workflow" | "Comment" | string;
  content: string;
  by: string | null;
  by_full_name?: string | null;
  at: string | null;
}

/** GET /approvals/{doctype}/{name}: the document an action points at, what the caller may do now, and its history. */
export interface WorkflowDocumentDetail extends WorkflowDocument {
  /** The document's current state. */
  workflow_state: string | null;
  /** The actions the caller may take now, e.g. ["Approve", "Reject"]; empty when there are none. */
  actions: string[];
  /** Every field of the document the caller may read. */
  document: Record<string, unknown>;
  history: WorkflowHistoryEntry[];
}

/** Which actions GET /approvals lists: Open (default), Completed, or all. Completed / all add rows only for an Administrator. */
export type WorkflowActionStatus = "Open" | "Completed" | "all";

/** The most documents POST /approvals/bulk_action takes at once. */
export const WORKFLOW_BULK_LIMIT = 50;

/** GET /approvals: the Workflow Actions the caller may act on (Open by default), newest first. */
export async function listWorkflowActions(p: { status?: WorkflowActionStatus; referenceDoctype?: string[]; workflowState?: string[]; limit?: number; start?: number } = {}): Promise<{ items: WorkflowAction[]; total: number }> {
  const res = await authRequest<{ data: WorkflowAction[] | null; meta?: { total?: number } }>(
    `/da-services/approvals${queryString({
      status: p.status && p.status !== "Open" ? p.status : undefined,
      reference_doctype: p.referenceDoctype?.length ? p.referenceDoctype.join(",") : undefined,
      workflow_state: p.workflowState?.length ? p.workflowState.join(",") : undefined,
      limit: p.limit ?? 200,
      start: p.start ?? 0,
    })}`,
  );
  const items = res.data ?? [];
  return { items, total: res.meta?.total ?? items.length };
}

/** GET /approvals/{doctype}/{name}: one document with the actions the caller may take and its history (oldest first). */
export async function fetchWorkflowDocument(doc: WorkflowDocument): Promise<WorkflowDocumentDetail> {
  const res = await authRequest<{ data: WorkflowDocumentDetail }>(
    `/da-services/approvals/${encodeURIComponent(doc.reference_doctype)}/${encodeURIComponent(doc.reference_name)}`,
  );
  return { ...res.data, actions: res.data.actions ?? [], history: res.data.history ?? [], document: res.data.document ?? {} };
}

/** POST /approvals/action: approve or reject one document; the remark (optional) is added to its comments. */
export async function applyWorkflowAction(doc: WorkflowDocument, decision: WorkflowDecision, remark?: string): Promise<WorkflowActionResult> {
  const res = await authRequest<{ data: WorkflowActionResult }>("/da-services/approvals/action", {
    method: "POST",
    body: { update_action: decision, ...doc, ...(remark ? { remark } : {}) },
  });
  return res.data;
}

/**
 * POST /approvals/bulk_action: the same decision and remark on several documents, sent in batches of 50. A document
 * that fails is reported in `failed`; the others go on.
 */
export async function applyWorkflowBulk(documents: WorkflowDocument[], decision: WorkflowDecision, remark?: string): Promise<WorkflowBulkResult> {
  const out: WorkflowBulkResult = { succeeded: [], failed: [], summary: { total: 0, succeeded: 0, failed: 0 } };
  for (let i = 0; i < documents.length; i += WORKFLOW_BULK_LIMIT) {
    const res = await authRequest<{ data: WorkflowBulkResult }>("/da-services/approvals/bulk_action", {
      method: "POST",
      body: { update_action: decision, documents: documents.slice(i, i + WORKFLOW_BULK_LIMIT), ...(remark ? { remark } : {}) },
    });
    out.succeeded.push(...(res.data.succeeded ?? []));
    out.failed.push(...(res.data.failed ?? []));
  }
  out.summary = { total: out.succeeded.length + out.failed.length, succeeded: out.succeeded.length, failed: out.failed.length };
  return out;
}
