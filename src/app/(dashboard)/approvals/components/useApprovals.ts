import { useEffect, useMemo, useState } from "react";
import type { DropdownOption } from "@/components/ui/Dropdown";
import { APPROVAL_TABS, type ApprovalTab } from "@/features/agents";
import { useAreaNames } from "@/features/geo";
import { decideChangeRequest, describeProfileError, fetchAgent, listChangeRequests, PENDING_CHANGE_STATUSES, type ChangeRequest } from "@/features/profile";
import { listAssignments, type ApiAssignmentRow } from "@/features/assignments";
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
import { allowsChanges, approvalResult, DECISION_API, describeDecisionError, historyTrail, isOpen, MIN_NOTE, outcomeFor, toApprovalRequest, toAssignmentApproval, type ApprovalResult, type Decision, type Outcome } from "./approvals";

/** Why the Kebele assignment approvals could not be read. */
const describeInboxError = (err: unknown) =>
  err instanceof ApiError && err.status === 404
    ? "Kebele assignment approvals are not available on this server yet."
    : err instanceof ApiError && err.status === 403
      ? "You cannot see the Kebele assignment approvals."
      : `Kebele assignment approvals could not be loaded: ${describeDecisionError(err)}`;

// Queue, selection and review-dialog state for the approvals workspace. Two sources:
// - DA profile changes: GET /profile/change-requests?status=Pending Supervisor,Pending Administrator, decided with
//   POST /profile/change-requests/{id}/decide: level 1 by a Supervisor of the DA's Woreda, level 2 by an OAN
//   Administrator, whose approval sends the change to the DA Registry (/approvals/action would only move its state).
//   Each row says whether the signed-in user may decide it now (can_decide).
// - Kebele assignments: the Workflow Actions of GET /approvals, decided with POST /approvals/action (or bulk_action),
//   their details from GET /assignments.
// After a decision the row shows its new status until reload.
export function useApprovals() {
  const role = useAuthStore((s) => s.role);
  /** The backend lets only a Supervisor of the DA's Woreda or an Admin decide; an Executive reads only. */
  const canDecide = role === "Supervisor" || role === "Admin";
  /** An Administrator may also list the requests already decided (GET /approvals?status=all). */
  const canShowDecided = role === "Admin";
  const [showDecided, setShowDecided] = useState(false);
  const withDecided = canShowDecided && showDecided;

  const [rows, setRows] = useState<ChangeRequest[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [agentNames, setAgentNames] = useState<Record<string, string>>({});
  /** Kebele assignments waiting in the approvals inbox, with the GET /assignments rows that describe them. */
  const [inbox, setInbox] = useState<{ actions: WorkflowAction[]; rows: ApiAssignmentRow[] } | null>(null);
  /** Why a source could not be read, when the other one could. */
  const [sourceError, setSourceError] = useState<string | null>(null);
  /** Decisions taken on inbox rows this session, by assignment id. */
  const [inboxDecided, setInboxDecided] = useState<Record<string, "Approved" | "Rejected">>({});

  const [tab, setTab] = useState<ApprovalTab>("all");
  const [woreda, setWoreda] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [notes, setNotes] = useState<Record<string, string>>({});
  /** Ids awaiting a reject / request-changes decision in the review dialog. */
  const [reviewIds, setReviewIds] = useState<string[] | null>(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState(false);
  /** What the last approval reached — drives the result dialog. */
  const [approved, setApproved] = useState<ApprovalResult | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [deciding, setDeciding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const readInbox = async () => {
      const { items } = await listWorkflowActions({ referenceDoctype: [KEBELE_ASSIGNMENT_DOCTYPE], ...(withDecided ? { status: "all" as const } : {}) });
      // One row per document: its Open action when it has one, else its latest.
      const byDoc = new Map<string, WorkflowAction>();
      for (const a of items) {
        const seen = byDoc.get(a.reference_name);
        if (!seen || (a.status === "Open" && seen.status !== "Open")) byDoc.set(a.reference_name, a);
      }
      const open = [...byDoc.values()].filter((a) => withDecided || a.status === "Open");
      // The assignment rows describe each action (agent, Kebele, effective date); without them it shows its id only.
      const rows = open.length ? await listAssignments({ limit: 500 }).then((r) => r.rows, () => [] as ApiAssignmentRow[]) : [];
      return { actions: open, rows };
    };
    Promise.allSettled([listChangeRequests({ ...(withDecided ? {} : { status: PENDING_CHANGE_STATUSES }), limit: 200 }), readInbox()]).then(([profile, workflow]) => {
      if (cancelled) return;
      if (profile.status === "rejected" && workflow.status === "rejected") {
        setLoadError(describeProfileError(profile.reason));
        return;
      }
      setRows(profile.status === "fulfilled" ? profile.value.items : []);
      setInbox(workflow.status === "fulfilled" ? workflow.value : { actions: [], rows: [] });
      setInboxDecided({});
      // An Executive only reads the queue and has no Workflow Action access: their 403 on the inbox is not an error to show.
      // A server without the approvals routes (404): POST /assignments makes a Kebele assignment Effective at once, so
      // none waits for approval and there is nothing to report.
      const inboxHidden =
        workflow.status === "rejected" &&
        workflow.reason instanceof ApiError &&
        (workflow.reason.status === 404 || (role === "Executive" && workflow.reason.status === 403));
      setSourceError(profile.status === "rejected" ? `Profile changes could not be loaded: ${describeProfileError(profile.reason)}` : workflow.status === "rejected" && !inboxHidden ? describeInboxError(workflow.reason) : null);
      setLoadError(null);
    });
    return () => {
      cancelled = true;
    };
  }, [attempt, withDecided, role]);

  // Woreda and Kebele names from the geo Master Data; a request shows its code until (or if not) it is read.
  const areaNames = useAreaNames([...(rows ?? []).map((r) => r.woreda), ...(inbox?.rows ?? []).flatMap((r) => [r.woreda, r.kebele])]);
  const requests = useMemo(() => {
    const profile = (rows ?? []).map((r) => toApprovalRequest(r, areaNames, agentNames));
    const assignments = (inbox?.actions ?? []).map((a) => {
      const req = toAssignmentApproval(a, inbox?.rows.find((r) => r.assignment_id === a.reference_name), areaNames);
      const decided = inboxDecided[a.reference_name];
      return decided ? { ...req, status: decided, trail: [...req.trail.slice(0, -1), { label: decided, detail: "Decided here", at: "Now", current: true }] } : req;
    });
    return [...profile, ...assignments];
  }, [rows, inbox, inboxDecided, areaNames, agentNames]);

  const kinds = APPROVAL_TABS.find((t) => t.key === tab)?.kinds ?? null;
  const list = requests.filter((r) => (!kinds || kinds.includes(r.kind)) && (!woreda || r.woredaCode === woreda));
  const selected = requests.find((r) => r.id === selectedId) ?? list[0] ?? null;

  // The DA's name for the selected profile request: the row's da_name, else the registry (GET /agents/{da_id}), once per DA.
  const selectedRow = selected?.source === "workflow" ? undefined : (rows ?? []).find((r) => r.name === selected?.id);
  const selectedDaId = selected?.source === "workflow" || selectedRow?.da_name ? undefined : selected?.daId;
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

  // The selected request's workflow history (GET /approvals/{doctype}/{name}): who moved it to which state, and the
  // remarks. Read again after a decision on it.
  const [historyTick, setHistoryTick] = useState(0);
  const [history, setHistory] = useState<{ key: string; detail: WorkflowDocumentDetail | null; error: string | null } | null>(null);
  const historyDoctype = selected ? (selected.source === "workflow" ? (selected.doctype ?? KEBELE_ASSIGNMENT_DOCTYPE) : PROFILE_CHANGE_DOCTYPE) : "";
  const historyKey = selected ? `${historyDoctype}|${selected.id}|${historyTick}` : "";
  useEffect(() => {
    if (!historyKey) return;
    const [reference_doctype, reference_name] = historyKey.split("|");
    let cancelled = false;
    fetchWorkflowDocument({ reference_doctype, reference_name }).then(
      (detail) => !cancelled && setHistory({ key: historyKey, detail, error: null }),
      (err: unknown) => !cancelled && setHistory({ key: historyKey, detail: null, error: describeDecisionError(err) }),
    );
    return () => {
      cancelled = true;
    };
  }, [historyKey]);
  const selectedHistory = history?.key === historyKey ? history : null;
  const selectedTrail = selected ? ((selectedHistory?.detail && historyTrail(selected, selectedHistory.detail)) ?? selected.trail) : [];

  const woredas: DropdownOption[] = [...new Set(requests.map((r) => r.woredaCode).filter((c): c is string => !!c))].map((code) => ({ value: code, label: areaNames[code] ? `${areaNames[code]} (${code})` : code }));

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
    if (!canDecide || deciding) return;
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
      if (doneInbox.length) setInboxDecided((prev) => ({ ...prev, ...Object.fromEntries(doneInbox.map((id) => [id, action === "approve" ? "Approved" : "Rejected"] as const)) }));
    }

    // Profile changes: their own decide call, which also sends an approved change to the DA Registry.
    const results = await Promise.allSettled(profileIds.map((id) => decideChangeRequest(id, DECISION_API[decision], note)));
    const updated = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    failures.push(...results.flatMap((r, i) => (r.status === "rejected" ? [`${profileIds[i]}: ${describeDecisionError(r.reason)}`] : [])));
    setRows((prev) => (prev ?? []).map((r) => updated.find((u) => u.name === r.name) ?? r));

    const done = new Set([...doneInbox, ...updated.map((u) => u.name)]);
    if (selected && done.has(selected.id)) setHistoryTick((n) => n + 1);
    setChecked((prev) => new Set([...prev].filter((id) => !done.has(id))));
    setDeciding(false);
    if (failures.length) setError(failures.join(" · "));
    // One banner reports both sources of a mixed (bulk) decision; approved profile changes also get the registry dialog.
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
    woreda,
    setWoreda,
    woredas,
    list,
    selected,
    setSelectedId,
    selectedTrail,
    historyLoading: !!selected && !selectedHistory,
    historyError: selectedHistory?.error ?? null,
    canShowDecided,
    showDecided: withDecided,
    setShowDecided: (value: boolean) => {
      setShowDecided(value);
      setChecked(new Set());
    },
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
