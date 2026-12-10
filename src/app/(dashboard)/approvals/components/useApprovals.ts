import { useEffect, useMemo, useState } from "react";
import { APPROVAL_TABS, type ApprovalTab } from "@/features/agents";
import { useAreaNames } from "@/features/geo";
import { decideChangeRequest, describeProfileError, fetchAgent, listChangeRequests, type ChangeRequest } from "@/features/profile";
import {
  applyWorkflowAction,
  applyWorkflowBulk,
  fetchWorkflowDocument,
  KEBELE_ASSIGNMENT_DOCTYPE,
  listWorkflowActions,
  type WorkflowAction,
  type WorkflowDocumentDetail,
} from "@/features/workflow";
import { ApiError } from "@/lib/api";
import { useAuthStore } from "@/store/useAuthStore";
import {
  allowsChanges,
  approvalResult,
  DECISION_API,
  describeDecisionError,
  historyTrail,
  isOpen,
  MIN_NOTE,
  outcomeFor,
  toApprovalRequest,
  toAssignmentApproval,
  type ApprovalResult,
  type Decision,
  type Outcome,
} from "./approvals";

/** Why the Kebele assignment approvals could not be read. */
const describeInboxError = (err: unknown) =>
  err instanceof ApiError && err.status === 403
    ? "You cannot see the Kebele assignment approvals."
    : `Kebele assignment approvals could not be loaded: ${describeDecisionError(err)}`;

type DetailEntry = { detail: WorkflowDocumentDetail | null; error: string | null };

/** The queue's status filter: requests still waiting (default), those already decided (the history), or both. */
export type ApprovalStatusFilter = "pending" | "decided" | "all";
export const APPROVAL_STATUS_FILTERS: { value: ApprovalStatusFilter; label: string }[] = [
  { value: "pending", label: "Pending" },
  { value: "decided", label: "Decided (history)" },
  { value: "all", label: "All statuses" },
];
/** Still waiting for a decision somewhere (here, or at the other level). */
const PENDING_CHIPS = new Set(["Awaiting verification", "With Supervisor", "With Administrator"]);
/** The most requests read per source; the queue pages through them on screen. */
const QUEUE_READ_LIMIT = 500;
export const QUEUE_PAGE_SIZE = 10;

// Queue, selection and review-dialog state for the approvals workspace. Two sources:
// - DA profile changes, approved twice: a DA's request waits for a Supervisor of the DA's Woreda (level 1), then for an
//   OAN Administrator (level 2), whose approval sends the change to the DA Registry. Listed with
//   GET /profile/change-requests (every status, so decided requests are the history; the backend lists what is in the
//   caller's scope and says on each row whether the caller may decide it now: can_decide), decided with
//   POST /profile/change-requests/{id}/decide (Approve / Reject / Request changes). Their trail is the request's own
//   level 1 / level 2 record.
// - Kebele assignments, on the Frappe Workflow APIs (Postman postman/Workflow): the queue from GET /approvals?status=all
//   (open and completed actions; the backend adds completed ones only for an Administrator), the
//   selected one's details and audit trail from GET /approvals/{reference_doctype}/{reference_name}, decided with
//   POST /approvals/action or /approvals/bulk_action (approve / reject).
// The queue is filtered by status (Pending by default, Decided = the history, All) and paged on screen. After a
// decision the row shows its new status until reload, and stays in the Pending list until then.
export function useApprovals() {
  const role = useAuthStore((s) => s.role);
  /** The backend lets only a Supervisor of the DA's Woreda or an Admin decide; an Executive reads only. */
  const canDecide = role === "Supervisor" || role === "Admin";

  /** Profile change requests waiting at either level. */
  const [rows, setRows] = useState<ChangeRequest[] | null>(null);
  /** The Kebele assignment Workflow Actions in the queue: one per document. */
  const [actions, setActions] = useState<WorkflowAction[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  /** Why one source could not be read, when the other one could. */
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [agentNames, setAgentNames] = useState<Record<string, string>>({});
  /** Kebele assignment decisions taken this session, by document name. */
  const [decided, setDecided] = useState<Record<string, "Approved" | "Rejected">>({});
  /** GET /approvals/{doctype}/{name} answers for Kebele assignments, by document name. */
  const [details, setDetails] = useState<Record<string, DetailEntry>>({});

  const [tab, setTabState] = useState<ApprovalTab>("all");
  const [statusFilter, setStatusFilterState] = useState<ApprovalStatusFilter>("pending");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(QUEUE_PAGE_SIZE);
  /** Requests decided on this page since the last load: they stay in the Pending list, showing their new status. */
  const [decidedHere, setDecidedHere] = useState<ReadonlySet<string>>(() => new Set());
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
  /** Ids awaiting a reject / request-changes decision in the review dialog. */
  const [reviewIds, setReviewIds] = useState<string[] | null>(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState(false);
  /** What the last profile approval reached: drives the result dialog. */
  const [approved, setApproved] = useState<ApprovalResult | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [deciding, setDeciding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const readInbox = async () => {
      const { items } = await listWorkflowActions({ referenceDoctype: [KEBELE_ASSIGNMENT_DOCTYPE], status: "all", limit: QUEUE_READ_LIMIT });
      // One row per document: its Open action while it waits, else its latest (newest first) completed one.
      const byDoc = new Map<string, WorkflowAction>();
      for (const a of items) {
        const seen = byDoc.get(a.reference_name);
        if (!seen || (a.status === "Open" && seen.status !== "Open")) byDoc.set(a.reference_name, a);
      }
      return [...byDoc.values()];
    };
    Promise.allSettled([listChangeRequests({ limit: QUEUE_READ_LIMIT }), readInbox()]).then(([profile, workflow]) => {
      if (cancelled) return;
      if (profile.status === "rejected" && workflow.status === "rejected") {
        setLoadError(describeProfileError(profile.reason));
        return;
      }
      setRows(profile.status === "fulfilled" ? profile.value.items : []);
      setActions(workflow.status === "fulfilled" ? workflow.value : []);
      setDecided({});
      setDecidedHere(new Set());
      setDetails({});
      // No approvals routes on the server (404: a Kebele assignment is Effective at once there, so none waits), or an
      // Executive with no Workflow Action access (403): nothing to report.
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

  // Woreda and Kebele names from the geo Master Data: the profile requests' Woredas and the assignment documents read so far.
  const docs = useMemo(() => Object.fromEntries(Object.entries(details).flatMap(([id, d]) => (d.detail ? [[id, d.detail.document]] : []))), [details]);
  const areaNames = useAreaNames([
    ...(rows ?? []).map((r) => r.woreda),
    ...Object.values(docs).flatMap((d) => [d.woreda, d.kebele].filter((c): c is string => typeof c === "string")),
  ]);
  const requests = useMemo(() => {
    const profile = (rows ?? []).map((r) => toApprovalRequest(r, areaNames, agentNames));
    const assignments = actions.map((a) => {
      const req = toAssignmentApproval(a, docs[a.reference_name], areaNames, agentNames);
      const done = decided[a.reference_name];
      return done ? { ...req, status: done, trail: [...req.trail.slice(0, -1), { label: done, detail: "Decided here", at: "Now", current: true }] } : req;
    });
    return [...profile, ...assignments];
  }, [rows, actions, docs, decided, areaNames, agentNames]);

  const kinds = APPROVAL_TABS.find((t) => t.key === tab)?.kinds ?? null;
  const inStatus = (r: (typeof requests)[number]) =>
    statusFilter === "all" || decidedHere.has(r.id) || (statusFilter === "pending") === PENDING_CHIPS.has(r.status);
  const filtered = requests.filter((r) => (!kinds || kinds.includes(r.kind)) && inStatus(r));
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const list = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const selected = list.find((r) => r.id === selectedId) ?? list[0] ?? null;
  const selectedIsWorkflow = selected?.source === "workflow";

  // The DA's name for the selected request: a profile row's da_name, else the registry (GET /agents/{da_id}), once per
  // DA. A Kebele assignment names its DA by DA-ID only (its `user` is an internal id), so it is always looked up.
  const selectedRow = selectedIsWorkflow ? undefined : (rows ?? []).find((r) => r.name === selected?.id);
  const selectedDaId = selectedRow?.da_name ? undefined : selected?.daId;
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

  // A selected Kebele assignment's document and audit trail: GET /approvals/{reference_doctype}/{reference_name}, once.
  const detailName = selectedIsWorkflow ? selected.id : "";
  const detailDoctype = selected?.doctype ?? KEBELE_ASSIGNMENT_DOCTYPE;
  const selectedEntry = detailName ? details[detailName] : undefined;
  useEffect(() => {
    if (!detailName || selectedEntry) return;
    let cancelled = false;
    fetchWorkflowDocument({ reference_doctype: detailDoctype, reference_name: detailName }).then(
      (detail) => !cancelled && setDetails((prev) => ({ ...prev, [detailName]: { detail, error: null } })),
      (err: unknown) => !cancelled && setDetails((prev) => ({ ...prev, [detailName]: { detail: null, error: describeDecisionError(err) } })),
    );
    return () => {
      cancelled = true;
    };
  }, [detailDoctype, detailName, selectedEntry]);
  // A Kebele assignment's trail is its workflow history, with a decision taken here added at its end; a profile change's
  // trail is its own level 1 / level 2 record.
  const selectedDecision = selected ? decided[selected.id] : undefined;
  const historySteps = selectedIsWorkflow && selectedEntry?.detail ? historyTrail(selected, selectedEntry.detail) : null;
  const selectedTrail = !selected
    ? []
    : historySteps
      ? selectedDecision
        ? [...historySteps.map((s) => ({ ...s, current: false })), { label: selectedDecision, detail: "Decided here", at: "Now", current: true }]
        : historySteps
      : selected.trail;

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

  const decide = async (ids: string[], decision: Decision, note: string) => {
    if (!canDecide || deciding || !ids.length) return;
    const inboxIds = ids.filter((id) => requests.find((r) => r.id === id)?.source === "workflow");
    const profileIds = ids.filter((id) => !inboxIds.includes(id));
    setDeciding(true);
    setError(null);
    const failures: string[] = [];

    // Kebele assignments: approve / reject through the workflow (no "request changes" there).
    const doneInbox: string[] = [];
    if (inboxIds.length && decision === "changes") {
      failures.push(`${inboxIds.join(", ")}: a Kebele assignment can only be approved or rejected.`);
    } else if (inboxIds.length) {
      const action = decision === "approve" ? "approve" : "reject";
      const docOf = (id: string) => ({ reference_doctype: requests.find((r) => r.id === id)?.doctype ?? KEBELE_ASSIGNMENT_DOCTYPE, reference_name: id });
      try {
        if (inboxIds.length === 1) {
          await applyWorkflowAction(docOf(inboxIds[0]), action, note || undefined);
          doneInbox.push(inboxIds[0]);
        } else {
          const out = await applyWorkflowBulk(inboxIds.map(docOf), action, note || undefined);
          doneInbox.push(...out.succeeded.map((s) => s.reference_name));
          failures.push(...out.failed.map((x) => `${x.reference_name}: ${x.error}`));
        }
      } catch (err) {
        failures.push(`${inboxIds.join(", ")}: ${describeDecisionError(err)}`);
      }
      if (doneInbox.length) setDecided((prev) => ({ ...prev, ...Object.fromEntries(doneInbox.map((id) => [id, action === "approve" ? "Approved" : "Rejected"] as const)) }));
    }

    // Profile changes: their own decide call. A Supervisor's approval passes the request on to an OAN Administrator; the
    // Administrator's sends the change to the DA Registry.
    const results = await Promise.allSettled(profileIds.map((id) => decideChangeRequest(id, DECISION_API[decision], note)));
    const updated = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    failures.push(...results.flatMap((r, i) => (r.status === "rejected" ? [`${profileIds[i]}: ${describeDecisionError(r.reason)}`] : [])));
    setRows((prev) => (prev ?? []).map((r) => updated.find((u) => u.name === r.name) ?? r));

    const done = new Set([...doneInbox, ...updated.map((u) => u.name)]);
    setDecidedHere((prev) => new Set([...prev, ...done]));
    setChecked((prev) => new Set([...prev].filter((id) => !done.has(id))));
    setDeciding(false);
    if (failures.length) setError(failures.join(" · "));
    // One banner reports both sources of a mixed (bulk) decision; approved profile changes also get the result dialog.
    const parts: string[] = [];
    if (doneInbox.length) {
      const count = doneInbox.length === 1 ? "1 Kebele assignment" : `${doneInbox.length} Kebele assignments`;
      parts.push(decision === "approve" ? `${count} approved.` : `${count} rejected. The remark is kept on the assignment.`);
    }
    if (updated.length) {
      if (decision === "approve") {
        const count = updated.length === 1 ? "1 profile change" : `${updated.length} profile changes`;
        if (doneInbox.length) parts.push(`${count} approved.`);
      } else {
        parts.push(outcomeFor(decision, updated.map((u) => u.name)).text);
      }
    }
    if (parts.length) setOutcome({ tone: decision === "approve" ? "success" : decision === "changes" ? "warning" : "info", text: parts.join(" ") });
    if (updated.length && decision === "approve") setApproved(approvalResult(updated));
  };

  /** The review dialog offers "Request changes" only when every request under review has it (profile changes). */
  const reviewAllowsChanges = !!reviewIds && allowsChanges(reviewIds.map((id) => requests.find((r) => r.id === id)).filter((r): r is NonNullable<typeof r> => !!r));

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

  const submitReview = (decision: "changes" | "reject") => {
    if (!reviewIds) return;
    if (reason.trim().length < MIN_NOTE) {
      setReasonError(true);
      return;
    }
    void decide(reviewIds, decision, reason.trim());
    setReviewIds(null);
  };

  return {
    loading: rows === null && !loadError,
    loadError,
    sourceError,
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
    historyLoading: selectedIsWorkflow && !selectedEntry,
    historyError: selectedIsWorkflow ? (selectedEntry?.error ?? null) : null,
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
    reviewAllowsChanges,
    reason,
    reasonError,
    changeReason,
    openReview,
    closeReview,
    submitReview,
    approved,
    closeApproved: () => setApproved(null),
    outcome,
    dismissOutcome: () => setOutcome(null),
  };
}
