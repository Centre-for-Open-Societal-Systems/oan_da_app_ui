// Shape of a row in the approval queue: DA profile changes (GET /profile/change-requests), Kebele assignments and DA
// broadcasts (GET /approvals), all decided through the Workflow APIs, see app/(dashboard)/approvals.
import type { PillTone } from "@/components/ui/Pill";

export type ApprovalKind = "Onboarding" | "Profile change" | "Assignment" | "Specialization" | "Broadcast";
/**
 * "Awaiting verification": waiting for the signed-in user's decision. "Pending": waiting for someone else's.
 * "Decided": a finished workflow action whose outcome the list does not tell (its history does).
 */
export type ApprovalRequestStatus = "Awaiting verification" | "Pending" | "Approved" | "Rejected" | "Cancelled" | "Decided";

export const APPROVAL_REQUEST_TONE: Record<ApprovalRequestStatus, PillTone> = {
  "Awaiting verification": "amber",
  Pending: "slate",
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
  /** The Frappe doctype of the document (its reference_doctype): approve / reject go to POST /approvals/action with it. */
  doctype: string;
}

export type ApprovalTab = "all" | "profile" | "assignment" | "broadcast";

export const APPROVAL_TABS: { key: ApprovalTab; label: string; kinds: ApprovalKind[] | null }[] = [
  { key: "all", label: "All", kinds: null },
  { key: "profile", label: "Profile changes", kinds: ["Profile change", "Specialization"] },
  { key: "assignment", label: "Assignments", kinds: ["Assignment"] },
  { key: "broadcast", label: "Broadcasts", kinds: ["Broadcast"] },
];
