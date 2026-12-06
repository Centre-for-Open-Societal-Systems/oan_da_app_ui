// Shape of a row in the approval queue: DA profile changes (GET /profile/change-requests) and Workflow Actions such as
// Kebele assignments (GET /approvals), see app/(dashboard)/approvals.
import type { PillTone } from "@/components/ui/Pill";

export type ApprovalKind = "Onboarding" | "Profile change" | "Assignment" | "Specialization";
/**
 * "Awaiting verification": waiting for the signed-in user's decision. "With Supervisor" / "With Administrator": waiting
 * at the other approval level. "Decided": a finished workflow action whose outcome the list does not tell (its
 * history does).
 */
export type ApprovalRequestStatus = "Awaiting verification" | "With Supervisor" | "With Administrator" | "Changes requested" | "Approved" | "Rejected" | "Cancelled" | "Decided";

export const APPROVAL_REQUEST_TONE: Record<ApprovalRequestStatus, PillTone> = {
  "Awaiting verification": "amber",
  "With Supervisor": "slate",
  "With Administrator": "blue",
  "Changes requested": "purple",
  Approved: "green",
  Rejected: "red",
  Cancelled: "slate",
  Decided: "slate",
};

export interface ApprovalTrailStep {
  label: string;
  detail: string;
  at: string;
  /** The step the request is currently waiting on. */
  current?: boolean;
  /** A DA Registry step of a profile change: not part of the workflow history, so kept beside it. */
  registry?: boolean;
}

export interface ApprovalRequest {
  id: string; // submission id
  kind: ApprovalKind;
  title: string;
  /** Short place shown in the queue row, e.g. "Adama" or "Assigned kebele 12". */
  place: string;
  kebele: string;
  woreda: string;
  /** Area-master code of the Woreda, for the queue filter (API-backed rows). */
  woredaCode?: string;
  /** The DA the request belongs to (API-backed rows). */
  daId?: string;
  submittedAt: string;
  submittedBy: { name: string; agentId: string; initials: string };
  status: ApprovalRequestStatus;
  data: { label: string; value: string; verified?: boolean }[];
  trail: ApprovalTrailStep[];
  /**
   * Where it is decided: "profile" (POST /profile/change-requests/{id}/decide, which also sends an approved change to
   * the DA Registry) or "workflow" (POST /approvals/action, approve / reject only). Profile when left out.
   */
  source?: "profile" | "workflow";
  /** The Frappe doctype of a "workflow" row (its reference_doctype). */
  doctype?: string;
  /** The decisions the signed-in user may give now (profile changes: from the backend's allowed_decisions). */
  allowedDecisions?: string[];
}

export type ApprovalTab = "all" | "onboarding" | "profile" | "assignment";

export const APPROVAL_TABS: { key: ApprovalTab; label: string; kinds: ApprovalKind[] | null }[] = [
  { key: "all", label: "All", kinds: null },
  { key: "onboarding", label: "Onboarding changes", kinds: ["Onboarding"] },
  { key: "profile", label: "Profile changes", kinds: ["Profile change", "Specialization"] },
  { key: "assignment", label: "Assignments", kinds: ["Assignment"] },
];
