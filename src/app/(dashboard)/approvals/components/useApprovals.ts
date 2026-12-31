import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { ApprovalRequest, ApprovalTab } from "@/features/agents";
import { useAreaNames } from "@/features/geo";
import { fetchAgent, useChangeValueNames } from "@/features/profile";
import {
  applyWorkflowAction,
  applyWorkflowBulk,
  BROADCAST_DOCTYPE,
  fetchWorkflowDocument,
  KEBELE_ASSIGNMENT_DOCTYPE,
  listWorkflowActions,
  PROFILE_CHANGE_DOCTYPE,
  type WorkflowAction,
  type WorkflowActionStatus,
  type WorkflowDocument,
  type WorkflowDocumentDetail,
} from "@/features/workflow";
import { ApiError } from "@/lib/api";
import { useAuthStore } from "@/store/useAuthStore";
import { decisionFailureReason, decisionOutcome, describeDecisionError, historyTrail, MIN_NOTE, submittedData, valueChanges, profileChangeFromDocument, toApprovalRequest, toAssignmentApproval, toBroadcastApproval, type Decision, type FailedDecision, type Outcome } from "./approvals";

/** Why the approvals list could not be read. */
const describeListError = (err: unknown) =>
  err instanceof ApiError && err.status === 403 ? "You cannot see the approvals list, so no request can be decided from here." : describeDecisionError(err);

type DetailEntry = { detail: WorkflowDocumentDetail | null; error: string | null };

/** The queue's status filter, sent as `status` of GET /approvals: Open (default), Completed, or every status. */
export const APPROVAL_STATUS_FILTERS: { value: WorkflowActionStatus; label: string }[] = [
  { value: "Open", label: "Open" },
  { value: "Completed", label: "Completed" },
  { value: "all", label: "All statuses" },
];
export const QUEUE_PAGE_SIZE = 10;

/** The Request Type tabs as the `reference_doctype` of GET /approvals; none for "All". */
const TAB_DOCTYPES: Record<ApprovalTab, string[] | undefined> = {
  all: undefined,
  profile: [PROFILE_CHANGE_DOCTYPE],
  assignment: [KEBELE_ASSIGNMENT_DOCTYPE],
  broadcast: [BROADCAST_DOCTYPE],
};

/** One page of GET /approvals, with the filters it was read for (`key`). */
interface QueuePage {
  key: string;
  items: WorkflowAction[];
  total: number;
  error: string | null;
}

const isOpenAction = (a: WorkflowAction) => a.status === "Open";

// Queue, selection and review-dialog state for the approvals workspace, on the Frappe Workflow APIs (backend
// docs/workflow-actions-integration.md):
// - The list is GET /approvals, one page at a time (limit / start). Request Type is sent as reference_doctype (DA
//   Profile Change Request, DA Kebele Assignment; none for All) and Status as status (Open, Completed, all). A row is a
//   Workflow Action: who created it, its document (the application number), its status and the workflow state.
// - The selected row's document (the submitted data), the actions the caller may take and its audit trail come from
//   GET /approvals/{reference_doctype}/{reference_name}.
// - A decision is POST /approvals/action or /approvals/bulk_action (approve / reject, with an optional remark); the list
//   is read again after it.
export function useApprovals() {
  const role = useAuthStore((s) => s.role);
  /** The profile change request a notification link names, if any. */
  const linkedRequest = useSearchParams().get("request");
  /** Only a Supervisor or an Admin decides; an Executive reads only. The workflow says which requests each may decide. */
  const canDecide = role === "Supervisor" || role === "Admin";

  const [tab, setTabState] = useState<ApprovalTab>("all");
  const [statusFilter, setStatusFilterState] = useState<WorkflowActionStatus>("Open");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(QUEUE_PAGE_SIZE);
  const [attempt, setAttempt] = useState(0);
  const [queue, setQueue] = useState<QueuePage | null>(null);
  /** GET /approvals/{doctype}/{name} answers, by document name. */
  const [details, setDetails] = useState<Record<string, DetailEntry>>({});
  const [agentNames, setAgentNames] = useState<Record<string, string>>({});

  /** The selected row: a Workflow Action id. */
  const [selectedId, setSelectedIdState] = useState<string | null>(null);
  /** The notification's request is shown until the user picks a row of the list. */
  const [linkOpen, setLinkOpen] = useState(true);
  const [linkMissingDismissed, setLinkMissingDismissed] = useState(false);
  /** Checked documents, by reference_name. */
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [notes, setNotes] = useState<Record<string, string>>({});
  /** Documents awaiting a reject decision in the review dialog. */
  const [reviewIds, setReviewIds] = useState<string[] | null>(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [deciding, setDeciding] = useState(false);

  const setTab = (next: ApprovalTab) => {
    setTabState(next);
    setPage(1);
  };
  const setStatusFilter = (next: WorkflowActionStatus) => {
    setStatusFilterState(next);
    setPage(1);
  };
  const setSelectedId = (id: string) => {
    setSelectedIdState(id);
    setLinkOpen(false);
  };

  const queueKey = JSON.stringify([tab, statusFilter, page, pageSize, attempt]);
  useEffect(() => {
    let cancelled = false;
    listWorkflowActions({ referenceDoctype: TAB_DOCTYPES[tab], status: statusFilter, limit: pageSize, start: (page - 1) * pageSize }).then(
      ({ items, total }) => !cancelled && setQueue({ key: queueKey, items, total, error: null }),
      (err: unknown) => !cancelled && setQueue({ key: queueKey, items: [], total: 0, error: describeListError(err) }),
    );
    return () => {
      cancelled = true;
    };
  }, [queueKey, tab, statusFilter, page, pageSize]);
  const listLoading = queue?.key !== queueKey;
  const list = useMemo(() => queue?.items ?? [], [queue]);
  // A page left empty by a decision (its last row was decided) steps back to the last page that has rows.
  if (queue && !listLoading && !queue.error && queue.items.length === 0 && page > 1) setPage(Math.max(1, Math.ceil(queue.total / pageSize)));

  // The document shown beside the list: the notification's request while its link is open, else the selected row (the
  // first one until a row is picked).
  const linked = linkOpen && linkedRequest ? linkedRequest : null;
  const selectedAction = linked ? (list.find((a) => a.reference_name === linked) ?? null) : (list.find((a) => a.name === selectedId) ?? list[0] ?? null);
  const targetName = linked ?? selectedAction?.reference_name ?? "";
  const targetDoctype = linked ? PROFILE_CHANGE_DOCTYPE : (selectedAction?.reference_doctype ?? "");
  const entry = targetName ? details[targetName] : undefined;
  useEffect(() => {
    if (!targetName || !targetDoctype || entry) return;
    let cancelled = false;
    fetchWorkflowDocument({ reference_doctype: targetDoctype, reference_name: targetName }).then(
      (detail) => !cancelled && setDetails((prev) => ({ ...prev, [targetName]: { detail, error: null } })),
      (err: unknown) => !cancelled && setDetails((prev) => ({ ...prev, [targetName]: { detail: null, error: describeDecisionError(err) } })),
    );
    return () => {
      cancelled = true;
    };
  }, [targetDoctype, targetName, entry]);
  const detail = entry?.detail ?? null;

  // The DA's name, from the registry (GET /agents/{da_id}), once per DA: both documents name their DA by DA-ID only.
  const docDaId = typeof detail?.document.da_id === "string" ? detail.document.da_id.toUpperCase() : "";
  const knownName = docDaId ? agentNames[docDaId] : undefined;
  useEffect(() => {
    if (!docDaId || knownName !== undefined) return;
    let cancelled = false;
    fetchAgent(docDaId)
      .then((a) => !cancelled && setAgentNames((n) => ({ ...n, [docDaId]: String(a.full_name ?? docDaId) })))
      .catch(() => !cancelled && setAgentNames((n) => ({ ...n, [docDaId]: docDaId })));
    return () => {
      cancelled = true;
    };
  }, [docDaId, knownName]);

  // Area names from the geo Master Data: the Woreda and Kebele of an assignment, any level of a broadcast.
  const areaNames = useAreaNames([detail?.document.region, detail?.document.zone, detail?.document.woreda, detail?.document.kebele].filter((c): c is string => typeof c === "string"));
  // A specialisation or marital status is sent as its code; the detail shows its name.
  const nameOf = useChangeValueNames();
  const selected = useMemo<ApprovalRequest | null>(() => {
    if (!detail) return null;
    // The caller may decide the document when the workflow offers them an action on it.
    const actionable = canDecide && detail.actions.length > 0;
    if (detail.reference_doctype === PROFILE_CHANGE_DOCTYPE) {
      return toApprovalRequest(profileChangeFromDocument(detail.reference_name, detail.document), { actionable, agentNames, nameOf });
    }
    const action: WorkflowAction = selectedAction ?? {
      name: detail.reference_name,
      reference_doctype: detail.reference_doctype,
      reference_name: detail.reference_name,
      workflow_state: detail.workflow_state,
      status: actionable ? "Open" : "Completed",
      creation: null,
    };
    if (detail.reference_doctype === BROADCAST_DOCTYPE) return toBroadcastApproval(action, detail.document, areaNames);
    return toAssignmentApproval(action, detail.document, areaNames, agentNames);
  }, [detail, selectedAction, canDecide, agentNames, nameOf, areaNames]);
  const selectedTrail = !selected || !detail ? [] : (historyTrail(selected, detail) ?? selected.trail);
  // The detail panel: the values the request changes, then the rest of its submitted data.
  const selectedChanges = useMemo(() => (detail ? valueChanges(detail, nameOf) : []), [detail, nameOf]);
  const selectedFields = useMemo(() => (selected ? submittedData(selected) : []), [selected]);

  // Only the Open rows of the page can be checked, each document once.
  const checkable = canDecide ? [...new Map(list.filter(isOpenAction).map((a) => [a.reference_name, a])).values()] : [];
  const checkedInView = checkable.filter((a) => checked.has(a.reference_name));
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
      checkable.forEach((a) => (allChecked ? next.delete(a.reference_name) : next.add(a.reference_name)));
      return next;
    });

  const setNote = (id: string, value: string) => setNotes((prev) => ({ ...prev, [id]: value }));

  // Approve or reject through the workflow: one document with POST /approvals/action, several with bulk_action (profile
  // changes and Kebele assignments may be mixed). The note goes with it as the remark. `ids` are document names.
  const decide = async (ids: string[], decision: Decision, note: string) => {
    const documents = ids.flatMap<WorkflowDocument>((id) => {
      const doctype = id === targetName ? targetDoctype : list.find((a) => a.reference_name === id)?.reference_doctype;
      return doctype ? [{ reference_doctype: doctype, reference_name: id }] : [];
    });
    if (!canDecide || deciding || !documents.length) return;
    setDeciding(true);
    const failures: FailedDecision[] = [];
    const done: string[] = [];
    try {
      if (documents.length === 1) {
        await applyWorkflowAction(documents[0], decision, note || undefined);
        done.push(documents[0].reference_name);
      } else {
        const out = await applyWorkflowBulk(documents, decision, note || undefined);
        done.push(...out.succeeded.map((s) => s.reference_name));
        failures.push(...out.failed.map((x) => ({ name: x.reference_name, reason: decisionFailureReason(x.error) })));
      }
    } catch (err) {
      // The call itself failed: none of its requests was decided.
      const reason = describeDecisionError(err);
      failures.push(...documents.map((d) => ({ name: d.reference_name, reason })));
    }
    setChecked((prev) => new Set([...prev].filter((id) => !done.includes(id))));
    setDeciding(false);
    if (done.length) {
      // The list and the decided documents are read again: a decided request leaves the Open list.
      setDetails((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => !done.includes(id))));
      setAttempt((n) => n + 1);
    }
    // One dialog for the whole decision: how many requests it was taken on, and those it failed on with why. It says
    // approved or rejected plainly, not the workflow's further levels.
    setOutcome(decisionOutcome(decision, done.length, failures));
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
    loading: queue === null,
    loadError: !listLoading ? (queue?.error ?? null) : null,
    /** The request a notification named, when it cannot be read (outside the caller's area, or gone). */
    linkMissing: linked && entry?.error && !linkMissingDismissed ? linked : null,
    dismissLinkMissing: () => setLinkMissingDismissed(true),
    reload: () => {
      setDetails({});
      setAttempt((n) => n + 1);
    },
    canDecide,
    deciding,
    tab,
    setTab,
    statusFilter,
    setStatusFilter,
    page,
    setPage,
    pageSize,
    setPageSize: (size: number) => {
      setPageSize(size);
      setPage(1);
    },
    total: queue?.total ?? 0,
    list,
    listLoading,
    /** The Workflow Action id of the row shown beside the list. */
    selectedActionId: selectedAction?.name,
    selected,
    setSelectedId,
    /** A row is picked but its document is not read yet, or could not be. */
    detailLoading: !!targetName && !entry,
    detailError: entry?.error ?? null,
    selectedTrail,
    selectedChanges,
    selectedFields,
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
