import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { APPROVAL_TABS, type ApprovalRequest, type ApprovalTab } from "@/features/agents";
import { useAreaNames } from "@/features/geo";
import { describeProfileError, fetchAgent, listChangeRequests, useChangeValueNames, type ChangeRequest } from "@/features/profile";
import {
  applyWorkflowAction,
  applyWorkflowBulk,
  fetchWorkflowDocument,
  KEBELE_ASSIGNMENT_DOCTYPE,
  listWorkflowActions,
  PROFILE_CHANGE_DOCTYPE,
  type WorkflowAction,
  type WorkflowDocumentDetail,
} from "@/features/workflow";
import { ApiError } from "@/lib/api";
import { useAuthStore } from "@/store/useAuthStore";
import { describeDecisionError, historyTrail, isOpen, MIN_NOTE, outcomeFor, toApprovalRequest, toAssignmentApproval, type Decision, type Outcome } from "./approvals";

/** Why the approvals inbox could not be read. */
const describeInboxError = (err: unknown) =>
  err instanceof ApiError && err.status === 403
    ? "You cannot see the approvals inbox, so no request can be decided from here."
    : `The approvals inbox could not be loaded, so no request can be decided from here: ${describeDecisionError(err)}`;

type DetailEntry = { detail: WorkflowDocumentDetail | null; error: string | null };
/**
 * What a decision taken here left the request in: its status chip, and the workflow state to name in its trail. An
 * approval may be one of several (a profile change goes "Approved by Supervisor", then "Approved by Admin"), so an
 * approved request can still read Pending.
 */
type Decided = { status: ApprovalRequest["status"]; label: string };

/** The queue status of a profile change after a decision, from its document as read back. */
function profileChangeStatus(detail: WorkflowDocumentDetail): ApprovalRequest["status"] {
  const status = detail.document.status;
  return status === "Approved" || status === "Rejected" || status === "Cancelled" ? status : "Pending";
}

/** The queue's status filter: requests still waiting (default), those already decided (the history), or both. */
export type ApprovalStatusFilter = "pending" | "decided" | "all";
export const APPROVAL_STATUS_FILTERS: { value: ApprovalStatusFilter; label: string }[] = [
  { value: "pending", label: "Pending" },
  { value: "decided", label: "Decided (history)" },
  { value: "all", label: "All statuses" },
];
/** Still waiting for a decision: the signed-in user's, or someone else's. */
const PENDING_CHIPS = new Set<ApprovalRequest["status"]>(["Awaiting verification", "Pending"]);
/** The most requests read per source; the queue pages through them on screen. */
const QUEUE_READ_LIMIT = 500;
export const QUEUE_PAGE_SIZE = 10;

/** The inbox as the queue reads it. */
interface Inbox {
  /** The Kebele assignment Workflow Actions: one per document, its Open action while it waits. */
  assignments: WorkflowAction[];
  /** The profile change requests with an Open action for the caller: those they may approve or reject now. */
  openProfileChanges: ReadonlySet<string>;
}

/** Every Open profile change action of the caller, read page by page so none is left out. */
async function readOpenProfileChanges(): Promise<Set<string>> {
  const open = new Set<string>();
  for (let start = 0; ; start += QUEUE_READ_LIMIT) {
    const { items, total } = await listWorkflowActions({ referenceDoctype: [PROFILE_CHANGE_DOCTYPE], status: "Open", limit: QUEUE_READ_LIMIT, start });
    for (const a of items) open.add(a.reference_name);
    if (items.length < QUEUE_READ_LIMIT || start + items.length >= total) return open;
  }
}

/**
 * Two reads of GET /approvals. The profile changes' Open actions on their own (status Open): read together with the
 * completed actions, the cap could fall before a waiting request's Open action, which then showed as Pending and could
 * not be decided. The Kebele assignments with status=all, as they are listed from the inbox itself (completed actions
 * come only for an Administrator).
 */
async function readInbox(): Promise<Inbox> {
  const [openProfileChanges, { items }] = await Promise.all([
    readOpenProfileChanges(),
    listWorkflowActions({ referenceDoctype: [KEBELE_ASSIGNMENT_DOCTYPE], status: "all", limit: QUEUE_READ_LIMIT }),
  ]);
  // One row per Kebele assignment: its Open action while it waits, else its latest (newest first) completed one.
  const byDoc = new Map<string, WorkflowAction>();
  for (const a of items) {
    const seen = byDoc.get(a.reference_name);
    if (!seen || (a.status === "Open" && seen.status !== "Open")) byDoc.set(a.reference_name, a);
  }
  return { assignments: [...byDoc.values()], openProfileChanges };
}

// Queue, selection and review-dialog state for the approvals workspace. Two kinds of request, both on the Frappe
// Workflow APIs (backend docs/workflow-actions-integration.md):
// - DA profile changes: listed with GET /profile/change-requests (every status, so decided requests are the history;
//   the backend lists what is in the caller's scope, each row with its changes). A Pending one can be decided by the
//   caller when it has an Open action in their inbox. Its workflow may ask for more than one approval (on the
//   development site: "Approved by Supervisor", then "Approved by Admin"); the request stays Pending until the last.
//   Those Open actions are read on their own (GET /approvals, status Open), apart from the completed ones.
// - Kebele assignments: listed from the inbox itself, GET /approvals?status=all.
// The selected request's audit trail (and an assignment's details) come from
// GET /approvals/{reference_doctype}/{reference_name}; a decision is POST /approvals/action or /approvals/bulk_action
// (approve / reject, with an optional remark).
// The queue is filtered by status (Pending by default, Decided = the history, All) and paged on screen. After a
// decision the row takes its new status at once, so an approved or rejected request leaves the Pending list.
export function useApprovals() {
  const role = useAuthStore((s) => s.role);
  /** The request a notification link names, if any. */
  const linkedRequest = useSearchParams().get("request");
  /** Only a Supervisor or an Admin decides; an Executive reads only. The workflow says which requests each may decide. */
  const canDecide = role === "Supervisor" || role === "Admin";

  /** Profile change requests in the caller's scope, any status. */
  const [rows, setRows] = useState<ChangeRequest[] | null>(null);
  const [inbox, setInbox] = useState<Inbox>({ assignments: [], openProfileChanges: new Set() });
  const [loadError, setLoadError] = useState<string | null>(null);
  /** Why one source could not be read, when the other one could. */
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [agentNames, setAgentNames] = useState<Record<string, string>>({});
  /** Decisions taken this session, by document name. */
  const [decided, setDecided] = useState<Record<string, Decided>>({});
  /** GET /approvals/{doctype}/{name} answers, by document name. */
  const [details, setDetails] = useState<Record<string, DetailEntry>>({});

  const [tab, setTabState] = useState<ApprovalTab>("all");
  const [statusFilter, setStatusFilterState] = useState<ApprovalStatusFilter>("pending");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(QUEUE_PAGE_SIZE);
  const setTab = (next: ApprovalTab) => {
    setTabState(next);
    setPage(1);
  };
  const setStatusFilter = (next: ApprovalStatusFilter) => {
    setStatusFilterState(next);
    setPage(1);
  };
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [notes, setNotes] = useState<Record<string, string>>({});
  /** Ids awaiting a reject decision in the review dialog. */
  const [reviewIds, setReviewIds] = useState<string[] | null>(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [deciding, setDeciding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.allSettled([listChangeRequests({ limit: QUEUE_READ_LIMIT }), readInbox()]).then(([profile, workflow]) => {
      if (cancelled) return;
      if (profile.status === "rejected" && workflow.status === "rejected") {
        setLoadError(describeProfileError(profile.reason));
        return;
      }
      setRows(profile.status === "fulfilled" ? profile.value.items : []);
      setInbox(workflow.status === "fulfilled" ? workflow.value : { assignments: [], openProfileChanges: new Set() });
      setDecided({});
      setDetails({});
      // No approvals routes on the server (404), or an Executive with no Workflow Action access (403): they only read
      // the queue, so there is nothing to report.
      const inboxQuiet =
        workflow.status === "rejected" &&
        workflow.reason instanceof ApiError &&
        (workflow.reason.status === 404 || (role === "Executive" && workflow.reason.status === 403));
      setSourceError(
        profile.status === "rejected"
          ? `Profile changes could not be loaded: ${describeProfileError(profile.reason)}`
          : workflow.status === "rejected" && !inboxQuiet
            ? describeInboxError(workflow.reason)
            : null,
      );
      setLoadError(null);
    });
    return () => {
      cancelled = true;
    };
  }, [attempt, role]);

  // Woreda and Kebele names from the geo Master Data, for the assignment documents read so far.
  const docs = useMemo(() => Object.fromEntries(Object.entries(details).flatMap(([id, d]) => (d.detail ? [[id, d.detail.document]] : []))), [details]);
  const areaNames = useAreaNames(Object.values(docs).flatMap((d) => [d.woreda, d.kebele].filter((c): c is string => typeof c === "string")));
  // A specialisation or marital status is sent as its code; the queue shows its name.
  const nameOf = useChangeValueNames();
  const requests = useMemo(() => {
    // A decision taken here shows on the row until the next load.
    const withDecision = (req: ApprovalRequest): ApprovalRequest => {
      const done = decided[req.id];
      return done ? { ...req, status: done.status, trail: [...req.trail.slice(0, -1), { label: done.label, detail: "Decided here", at: "Now", current: true }] } : req;
    };
    const profile = (rows ?? []).map((r) => toApprovalRequest(r, { actionable: canDecide && inbox.openProfileChanges.has(r.name), agentNames, nameOf }));
    const assignments = inbox.assignments.map((a) => toAssignmentApproval(a, docs[a.reference_name], areaNames, agentNames));
    return [...profile, ...assignments].map(withDecision);
  }, [rows, inbox, docs, decided, areaNames, agentNames, nameOf, canDecide]);

  // A notification opens the queue on its request (/approvals?request=<id>): once the queue is read, that request is
  // selected, on the page that holds it, with the status filter widened when it is no longer waiting. Done once per
  // link and load, so the user can move on from it.
  const linkKey = linkedRequest && rows !== null ? `${linkedRequest}:${attempt}` : null;
  const [openedLink, setOpenedLink] = useState<string | null>(null);
  const [linkMissing, setLinkMissing] = useState<string | null>(null);
  if (linkKey && linkKey !== openedLink) {
    setOpenedLink(linkKey);
    const target = requests.find((r) => r.id === linkedRequest);
    setLinkMissing(target ? null : linkedRequest);
    if (target) {
      const waiting = PENDING_CHIPS.has(target.status);
      const pool = requests.filter((r) => !waiting || PENDING_CHIPS.has(r.status));
      setTabState("all");
      setStatusFilterState(waiting ? "pending" : "all");
      setPage(Math.floor(pool.indexOf(target) / pageSize) + 1);
      setSelectedId(target.id);
    }
  }

  const kinds = APPROVAL_TABS.find((t) => t.key === tab)?.kinds ?? null;
  // A request decided here takes its new status at once: an approved or rejected one leaves the Pending list for the
  // Decided one, and one that waits for a further approval stays Pending.
  const inStatus = (r: ApprovalRequest) => statusFilter === "all" || (statusFilter === "pending") === PENDING_CHIPS.has(r.status);
  const filtered = requests.filter((r) => (!kinds || kinds.includes(r.kind)) && inStatus(r));
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const list = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const selected = list.find((r) => r.id === selectedId) ?? list[0] ?? null;

  // The DA's name for the selected request, from the registry (GET /agents/{da_id}), once per DA: a profile change
  // and a Kebele assignment both name their DA by DA-ID only.
  const selectedDaId = selected?.daId;
  const knownName = selectedDaId ? agentNames[selectedDaId] : undefined;
  useEffect(() => {
    if (!selectedDaId || knownName !== undefined) return;
    let cancelled = false;
    fetchAgent(selectedDaId)
      .then((a) => !cancelled && setAgentNames((n) => ({ ...n, [selectedDaId]: String(a.full_name ?? selectedDaId) })))
      .catch(() => !cancelled && setAgentNames((n) => ({ ...n, [selectedDaId]: selectedDaId })));
    return () => {
      cancelled = true;
    };
  }, [selectedDaId, knownName]);

  // The selected request's document and audit trail: GET /approvals/{reference_doctype}/{reference_name}, once.
  const detailName = selected?.id ?? "";
  const detailDoctype = selected?.doctype ?? "";
  const selectedEntry = detailName ? details[detailName] : undefined;
  useEffect(() => {
    if (!detailName || !detailDoctype || selectedEntry) return;
    let cancelled = false;
    fetchWorkflowDocument({ reference_doctype: detailDoctype, reference_name: detailName }).then(
      (detail) => !cancelled && setDetails((prev) => ({ ...prev, [detailName]: { detail, error: null } })),
      (err: unknown) => {
        if (cancelled) return;
        // An Executive only reads the queue and has no Workflow Action access (403), as for the inbox: nothing to
        // report, the request keeps its own short trail.
        const quiet = role === "Executive" && err instanceof ApiError && err.status === 403;
        setDetails((prev) => ({ ...prev, [detailName]: { detail: null, error: quiet ? null : describeDecisionError(err) } }));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [detailDoctype, detailName, selectedEntry, role]);
  // The trail is the document's workflow history (read again after a decision taken here, so it includes it); the
  // request's own short trail until the history is read, or when it cannot be.
  const historySteps = selected && selectedEntry?.detail ? historyTrail(selected, selectedEntry.detail) : null;
  const selectedTrail = !selected ? [] : (historySteps ?? selected.trail);

  const checkable = list.filter(isOpen);
  const checkedInView = checkable.filter((r) => checked.has(r.id));
  const allChecked = checkable.length > 0 && checkedInView.length === checkable.length;

  const toggle = (id: string) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleAll = () =>
    setChecked((prev) => {
      const next = new Set(prev);
      checkable.forEach((r) => (allChecked ? next.delete(r.id) : next.add(r.id)));
      return next;
    });

  const setNote = (id: string, value: string) => setNotes((prev) => ({ ...prev, [id]: value }));

  // Approve or reject through the workflow: one document with POST /approvals/action, several with bulk_action (profile
  // changes and Kebele assignments may be mixed). The note goes with it as the remark.
  const decide = async (ids: string[], decision: Decision, note: string) => {
    const documents = ids.flatMap((id) => {
      const doctype = requests.find((r) => r.id === id)?.doctype;
      return doctype ? [{ reference_doctype: doctype, reference_name: id }] : [];
    });
    if (!canDecide || deciding || !documents.length) return;
    setDeciding(true);
    setError(null);
    const failures: string[] = [];
    const done: string[] = [];
    try {
      if (documents.length === 1) {
        await applyWorkflowAction(documents[0], decision, note || undefined);
        done.push(documents[0].reference_name);
      } else {
        const out = await applyWorkflowBulk(documents, decision, note || undefined);
        done.push(...out.succeeded.map((s) => s.reference_name));
        failures.push(...out.failed.map((x) => `${x.reference_name}: ${x.error}`));
      }
    } catch (err) {
      failures.push(`${documents.map((d) => d.reference_name).join(", ")}: ${describeDecisionError(err)}`);
    }
    // Each decided document is read again: its history now holds the decision, and a profile change says whether it is
    // finished or waits for the next approval. A document that cannot be read back shows the decision as taken.
    const taken: Decided = decision === "approve" ? { status: "Approved", label: "Approved" } : { status: "Rejected", label: "Rejected" };
    const decidedDocs = documents.filter((d) => done.includes(d.reference_name));
    const fresh = await Promise.allSettled(decidedDocs.map((d) => fetchWorkflowDocument(d)));
    const after: Record<string, Decided> = {};
    const readBack: Record<string, DetailEntry> = {};
    decidedDocs.forEach((d, i) => {
      const read = fresh[i];
      const detail = read.status === "fulfilled" ? read.value : null;
      if (detail) readBack[d.reference_name] = { detail, error: null };
      after[d.reference_name] = detail && d.reference_doctype === PROFILE_CHANGE_DOCTYPE ? { status: profileChangeStatus(detail), label: detail.workflow_state || taken.label } : taken;
    });
    if (done.length) {
      setDecided((prev) => ({ ...prev, ...after }));
      // A document that could not be read back loses its older detail, so its history is asked for again when selected.
      setDetails((prev) => ({ ...Object.fromEntries(Object.entries(prev).filter(([id]) => !done.includes(id))), ...readBack }));
    }
    setChecked((prev) => new Set([...prev].filter((id) => !done.includes(id))));
    setDeciding(false);
    if (failures.length) setError(failures.join(" · "));
    if (done.length) {
      const waiting = decision === "approve" ? Object.values(after).filter((d) => d.status === "Pending").length : 0;
      const outcome = outcomeFor(decision, done.length);
      setOutcome(waiting ? { ...outcome, text: `${outcome.text} ${waiting === 1 ? "1 still waits" : `${waiting} still wait`} for the next approval.` } : outcome);
    }
  };

  const openReview = (ids: string[], prefill = "") => {
    setReviewIds(ids);
    setReason(prefill);
    setReasonError(false);
  };

  const closeReview = () => setReviewIds(null);

  const changeReason = (value: string) => {
    setReason(value);
    setReasonError(false);
  };

  const submitReview = () => {
    if (!reviewIds) return;
    if (reason.trim().length < MIN_NOTE) {
      setReasonError(true);
      return;
    }
    void decide(reviewIds, "reject", reason.trim());
    setReviewIds(null);
  };

  return {
    loading: rows === null && !loadError,
    loadError,
    sourceError,
    /** The request a notification named, when it is not in the caller's queue. */
    linkMissing,
    dismissLinkMissing: () => setLinkMissing(null),
    reload: () => setAttempt((n) => n + 1),
    canDecide,
    deciding,
    error,
    dismissError: () => setError(null),
    tab,
    setTab,
    statusFilter,
    setStatusFilter,
    page: currentPage,
    setPage,
    pageSize,
    setPageSize: (size: number) => {
      setPageSize(size);
      setPage(1);
    },
    total: filtered.length,
    list,
    selected,
    setSelectedId,
    selectedTrail,
    historyLoading: !!selected && !selectedEntry,
    historyError: selectedEntry?.error ?? null,
    checked,
    checkable,
    checkedInView,
    allChecked,
    toggle,
    toggleAll,
    notes,
    setNote,
    decide,
    reviewIds,
    reason,
    reasonError,
    changeReason,
    openReview,
    closeReview,
    submitReview,
    outcome,
    dismissOutcome: () => setOutcome(null),
  };
}
