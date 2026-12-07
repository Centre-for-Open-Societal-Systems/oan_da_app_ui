import { useEffect, useMemo, useState } from "react";
import type { DropdownOption } from "@/components/ui/Dropdown";
import { APPROVAL_TABS, type ApprovalTab } from "@/features/agents";
import { useAreaNames } from "@/features/geo";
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
import { describeDecisionError, historyTrail, isOpen, MIN_NOTE, toAssignmentApproval, type Decision, type Outcome } from "./approvals";

/** Why the approvals inbox could not be read. */
const describeInboxError = (err: unknown) =>
  err instanceof ApiError && err.status === 403
    ? "You cannot see the Kebele assignment approvals."
    : `Kebele assignment approvals could not be loaded: ${describeDecisionError(err)}`;

/** Shown when the server has no approvals routes yet (404): nothing can wait for approval there. */
const INBOX_NOT_DEPLOYED = "Kebele assignment approvals are not available on this server yet.";

type DetailEntry = { detail: WorkflowDocumentDetail | null; error: string | null };

// Queue, selection and review-dialog state for the approvals workspace, on the Frappe Workflow APIs only (Postman
// postman/Workflow):
// - GET /approvals?reference_doctype=DA Kebele Assignment: the queue, the pending (Open) Workflow Actions waiting on the caller.
// - GET /approvals/{reference_doctype}/{reference_name}: the selected request's details (its `document`: DA, Kebele,
//   Woreda, effective date, geofence) and its audit trail (`history`: each state change and remark, oldest first).
// - POST /approvals/action and /approvals/bulk_action: approve / reject, with a remark.
// After a decision the row shows its new status until reload.
export function useApprovals() {
  const role = useAuthStore((s) => s.role);
  /** The backend lets only a Supervisor of the DA's Woreda or an Admin decide; an Executive reads only. */
  const canDecide = role === "Supervisor" || role === "Admin";

  /** The Workflow Actions in the queue: one per document. */
  const [actions, setActions] = useState<WorkflowAction[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  /** A note about the queue that does not stop the page (e.g. the routes are not deployed). */
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  /** Decisions taken this session, by document name. */
  const [decided, setDecided] = useState<Record<string, "Approved" | "Rejected">>({});
  /** GET /approvals/{doctype}/{name} answers, by document name; read again after a decision on it. */
  const [details, setDetails] = useState<Record<string, DetailEntry>>({});

  const [tab, setTab] = useState<ApprovalTab>("all");
  const [woreda, setWoreda] = useState("");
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
    listWorkflowActions({ referenceDoctype: [KEBELE_ASSIGNMENT_DOCTYPE] }).then(
      ({ items }) => {
        if (cancelled) return;
        // The Open actions only (the pending requests), one row per document.
        const byDoc = new Map<string, WorkflowAction>();
        for (const a of items) if (a.status === "Open" && !byDoc.has(a.reference_name)) byDoc.set(a.reference_name, a);
        setActions([...byDoc.values()]);
        setDecided({});
        setDetails({});
        setSourceError(null);
        setLoadError(null);
      },
      (err: unknown) => {
        if (cancelled) return;
        // No approvals routes on the server (404), or an Executive with no Workflow Action access (403): an empty queue
        // with a note, not a failed page.
        const quiet = err instanceof ApiError && (err.status === 404 || (role === "Executive" && err.status === 403));
        if (quiet) {
          setActions([]);
          setSourceError(err.status === 404 ? INBOX_NOT_DEPLOYED : null);
          setLoadError(null);
        } else {
          setLoadError(describeInboxError(err));
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [attempt, role]);

  // Woreda and Kebele names from the geo Master Data, for the documents read so far.
  const docs = useMemo(() => Object.fromEntries(Object.entries(details).flatMap(([id, d]) => (d.detail ? [[id, d.detail.document]] : []))), [details]);
  const areaNames = useAreaNames(Object.values(docs).flatMap((d) => [d.woreda, d.kebele].filter((c): c is string => typeof c === "string")));
  const requests = useMemo(
    () =>
      (actions ?? []).map((a) => {
        const req = toAssignmentApproval(a, docs[a.reference_name], areaNames);
        const done = decided[a.reference_name];
        return done ? { ...req, status: done, trail: [...req.trail.slice(0, -1), { label: done, detail: "Decided here", at: "Now", current: true }] } : req;
      }),
    [actions, docs, decided, areaNames],
  );

  const kinds = APPROVAL_TABS.find((t) => t.key === tab)?.kinds ?? null;
  const list = requests.filter((r) => (!kinds || kinds.includes(r.kind)) && (!woreda || r.woredaCode === woreda));
  const selected = requests.find((r) => r.id === selectedId) ?? list[0] ?? null;

  // The selected request's document and audit trail: GET /approvals/{reference_doctype}/{reference_name}.
  const selectedDoctype = selected?.doctype ?? KEBELE_ASSIGNMENT_DOCTYPE;
  const selectedName = selected?.id ?? "";
  const selectedEntry = selectedName ? details[selectedName] : undefined;
  useEffect(() => {
    if (!selectedName || selectedEntry) return;
    let cancelled = false;
    fetchWorkflowDocument({ reference_doctype: selectedDoctype, reference_name: selectedName }).then(
      (detail) => !cancelled && setDetails((prev) => ({ ...prev, [selectedName]: { detail, error: null } })),
      (err: unknown) => !cancelled && setDetails((prev) => ({ ...prev, [selectedName]: { detail: null, error: describeDecisionError(err) } })),
    );
    return () => {
      cancelled = true;
    };
  }, [selectedDoctype, selectedName, selectedEntry]);
  // The audit trail is read once per request. A decision taken here is added at its end, without reading it again.
  const selectedDecision = selected ? decided[selected.id] : undefined;
  const historySteps = selected && selectedEntry?.detail ? historyTrail(selected, selectedEntry.detail) : null;
  const selectedTrail = !selected
    ? []
    : historySteps
      ? selectedDecision
        ? [...historySteps.map((s) => ({ ...s, current: false })), { label: selectedDecision, detail: "Decided here", at: "Now", current: true }]
        : historySteps
      : selected.trail;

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

  // Approve / reject through the workflow: POST /approvals/action for one, /approvals/bulk_action for several.
  const decide = async (ids: string[], decision: Decision, note: string) => {
    if (!canDecide || deciding || !ids.length) return;
    if (decision === "changes") {
      setError("A Kebele assignment can only be approved or rejected.");
      return;
    }
    const action = decision === "approve" ? "approve" : "reject";
    const docOf = (id: string) => ({ reference_doctype: requests.find((r) => r.id === id)?.doctype ?? KEBELE_ASSIGNMENT_DOCTYPE, reference_name: id });
    setDeciding(true);
    setError(null);
    const done: string[] = [];
    const failures: string[] = [];
    try {
      if (ids.length === 1) {
        await applyWorkflowAction(docOf(ids[0]), action, note || undefined);
        done.push(ids[0]);
      } else {
        const out = await applyWorkflowBulk(ids.map(docOf), action, note || undefined);
        done.push(...out.succeeded.map((s) => s.reference_name));
        failures.push(...out.failed.map((x) => `${x.reference_name}: ${x.error}`));
      }
    } catch (err) {
      failures.push(`${ids.join(", ")}: ${describeDecisionError(err)}`);
    }
    if (done.length) {
      setDecided((prev) => ({ ...prev, ...Object.fromEntries(done.map((id) => [id, action === "approve" ? "Approved" : "Rejected"] as const)) }));
      const count = done.length === 1 ? "1 Kebele assignment" : `${done.length} Kebele assignments`;
      setOutcome({ tone: action === "approve" ? "success" : "info", text: action === "approve" ? `${count} approved.` : `${count} rejected. The remark is kept on the assignment.` });
    }
    setChecked((prev) => new Set([...prev].filter((id) => !done.includes(id))));
    setDeciding(false);
    if (failures.length) setError(failures.join(" · "));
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
    loading: actions === null && !loadError,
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
    /** Kebele assignments are approved or rejected only: no "Request changes". */
    reviewAllowsChanges: false,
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
