import { authRequest } from "@/features/auth";
import { scheduledAt, toSchedule } from "@/lib/schedule";
import { newestFirst } from "@/lib/utils";
import { useAuthStore } from "@/store/useAuthStore";
import { kebeleName, loadKebeleNames } from "./kebeleNames";
import { withVisitKebeles } from "./visitKebeles";
import type { PlannerStatus, VisitRecord, VisitStatus } from "./types";

/** One question a farmer asked and the advice given, on an Advisory visit. */
export interface AdvisoryQa {
  question: string;
  answer: string;
}

/** The visit type that carries questions and answers. */
export const ADVISORY_VISIT_TYPE = "Advisory";

/** One row of GET /v1/da-services/visits (the fields the portal reads). */
export interface ApiVisit {
  /** Visit id, e.g. "DA-VIS-2026-0000123". */
  name: string;
  da_id: string;
  /** The DA's name, for display; until the backend sends it the DA-ID is shown. */
  da_name?: string | null;
  /** Frappe User (email) of the DA the visit belongs to, as sent when it was planned. */
  user?: string | null;
  farmer_id: string;
  /** The name sent when the visit was planned; older visits may not have one. */
  farmer_name?: string | null;
  visit_type: string;
  purpose: string | null;
  /**
   * "2026-10-16T10:30:00", server local time: built from scheduled_date + scheduled_time when the row is read (readVisit).
   * Empty on a visit that was never scheduled (unplanned / ODK-reported).
   */
  scheduled_at: string | null;
  /** "2026-10-16", as the backend stores it. */
  scheduled_date?: string | null;
  /** "10:30:00", as the backend stores it. */
  scheduled_time?: string | null;
  started_at?: string | null;
  completed_at?: string | null;
  modified?: string | null;
  duration_min: number;
  /** High / Medium / Low, as planned. */
  priority?: string | null;
  priority_reason?: string | null;
  kebele: string | null;
  plot_ref: string | null;
  /** The plot's display name as sent when the visit was planned. */
  plot_name?: string | null;
  assigned_by: string | null;
  /** Planned, Confirmed, In progress, Physical Visit Complete, Missed, Rescheduled, Cancelled or Superseded. */
  physical_status: string;
  /** 1 for a visit that was missed and then rescheduled (its row is Superseded now): still a missed visit for the counts. */
  is_missed?: number | null;
  /** Planned / Confirmed / Completed / Missed, or a raw physical status (Cancelled, Rescheduled …). */
  ui_status: string;
  /** The planner's card colour, derived by the backend. */
  planner_status?: PlannerStatus;
  /** Unknown, Confirmed, Tentative or Declined. */
  farmer_confirmation?: string | null;
  confirmation_note?: string | null;
  location_lat?: number | null;
  location_lng?: number | null;
  /** The visit's position; both null when none was captured. */
  latitude?: number | null;
  longitude?: number | null;
  /** An Advisory visit's questions; empty for other types. Always on GET /visits/{id}; on list rows once the backend sends it. */
  advisory_qa?: AdvisoryQa[];
}

export interface VisitQuery {
  /** One day, "2026-10-16". Wins over from/to. */
  date?: string;
  from?: string;
  to?: string;
  /** Planned / Confirmed / Completed / Missed or a physical status. */
  status?: string;
  /** Only this farmer's visits (the profile's Visit history). */
  farmer_id?: string;
  /** Only this DA's visits. Without it a DA gets every visit in their assigned Kebeles. */
  da_id?: string;
  /** Crop Survey / Livestock Survey / Services / Advisory / Follow-up. Older backends ignore it; rows carry visit_type. */
  visit_type?: string;
  limit?: number;
  start?: number;
}

/** A visit as the screens read it: `scheduled_at` built from the backend's scheduled_date + scheduled_time. */
export const readVisit = <T extends ApiVisit>(v: T): T => ({ ...v, scheduled_at: scheduledAt(v) });

/** GET /v1/da-services/visits: visits the caller may see, earliest first. The Kebele names are read too (see kebeleName). */
export async function listVisits(q: VisitQuery = {}): Promise<{ items: ApiVisit[]; total: number }> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(q)) if (value !== undefined && value !== "") query.set(key, String(value));
  const res = await authRequest<{ data: ApiVisit[]; meta: { total: number } }>(`/da-services/visits?${query}`);
  const items = res.data.map(readVisit);
  await loadKebeleNames(items.map((v) => v.kebele));
  return { items, total: res.meta.total };
}

/**
 * Visits for the Visits table. A picked day (`q.date`) is that day's schedule, earliest time first. Without one it is
 * the `limit` most recently planned visits, newest first, by visit id (DA-VIS-2026-0000123), which the backend hands
 * out in the order visits are planned (the scheduled time breaks a tie). GET /visits takes no sort order, so every
 * page is read and ordered here.
 */
export async function listLatestVisits(q: Omit<VisitQuery, "limit" | "start">, limit: number): Promise<{ items: ApiVisit[]; all: ApiVisit[]; total: number; capped: boolean }> {
  // A visit saved without a Kebele shows its DA's (withVisitKebeles).
  const { items: listed, capped } = await listAllVisits(q);
  const read = await withVisitKebeles(listed);
  const all = q.date
    ? [...read].sort((a, b) => (visitTime(a) ?? "").localeCompare(visitTime(b) ?? ""))
    : newestFirst(newestFirst(read, visitTime), (v) => v.name);
  return { items: all.slice(0, limit), all, total: all.length, capped };
}

/** Rows per page when every visit is read, the API's maximum. */
const VISIT_PAGE = 500;
/** Pages read at most for one list (10,000 visits). */
const MAX_VISIT_PAGES = 20;

/** Every visit of a query, and whether the read stopped at MAX_VISIT_PAGES (so counts from it are a lower bound). */
export interface AllVisits {
  items: ApiVisit[];
  capped: boolean;
}

// Reads in flight, by user and query: the table and the tiles mount together and share one read. Nothing is kept once
// it settles, so a later read (after an action, or by another user) is fresh.
const inFlight = new Map<string, Promise<AllVisits>>();

/**
 * Every visit matching `q`, read page by page. GET /visits sends meta.total as the size of the page, not of the whole
 * list, so the pages are read until a short one, at most MAX_VISIT_PAGES.
 */
export function listAllVisits(q: Omit<VisitQuery, "limit" | "start"> = {}): Promise<AllVisits> {
  const key = JSON.stringify([useAuthStore.getState().user?.id ?? "", q]);
  let read = inFlight.get(key);
  if (!read) {
    read = (async () => {
      const items: ApiVisit[] = [];
      for (let page = 0; page < MAX_VISIT_PAGES; page++) {
        const { items: rows } = await listVisits({ ...q, limit: VISIT_PAGE, start: items.length });
        items.push(...rows);
        if (rows.length < VISIT_PAGE) return { items, capped: false };
      }
      return { items, capped: true };
    })().finally(() => inFlight.delete(key));
    inFlight.set(key, read);
  }
  return read;
}

/** When a visit happens: scheduled, else started, completed or last changed (a visit that was never scheduled). */
export const visitTime = (v: Pick<ApiVisit, "scheduled_at" | "started_at" | "completed_at" | "modified">): string | null =>
  v.scheduled_at || v.started_at || v.completed_at || v.modified || null;

const UI_STATUSES: readonly VisitStatus[] = ["Confirmed", "Planned", "Completed", "Missed"];

/** The farmer's name on a visit, or their registry id when the visit has no name (planned before names were stored). */
export const visitFarmerLabel = (v: { farmer_id: string; farmer_name?: string | null }) => v.farmer_name?.trim() || v.farmer_id;

/** An API visit in the table's shape. The table shows physical_status; `status` keeps the backend's ui_status grouping. */
export function toVisitRecord(v: ApiVisit): VisitRecord {
  // A visit that was never scheduled shows when it started / completed instead, rather than breaking the list.
  const when = visitTime(v);
  const at = when ? new Date(when.replace(" ", "T")) : null;
  return {
    id: v.name,
    date: at && !Number.isNaN(at.getTime()) ? at.toLocaleDateString("en-US", { month: "short", day: "2-digit", year: "numeric" }) : "—",
    time: when ? when.slice(11, 16) : "",
    agent: v.da_name?.trim() || v.da_id,
    daId: v.da_id,
    ownerUser: v.user ?? undefined,
    farmerId: v.farmer_id,
    farmerName: visitFarmerLabel(v),
    farmerEmail: "",
    kebele: kebeleName(v.kebele) ?? "—",
    purpose: v.purpose || v.visit_type,
    status: (UI_STATUSES as readonly string[]).includes(v.ui_status) ? (v.ui_status as VisitStatus) : "Missed",
    plotRef: v.plot_ref ?? "—",
    durationMin: v.duration_min,
    assignedBy: v.assigned_by ?? undefined,
    physicalStatus: v.physical_status,
    scheduledDate: when ? when.slice(0, 10) : undefined,
    visitType: v.visit_type || undefined,
  };
}

/**
 * The status every visit screen shows: the backend physical_status. `status` (ui_status, with "Missed" standing in for
 * any other value) is only a fallback for sample records, which have no physical status.
 */
export const visitStatusLabel = (v: Pick<VisitRecord, "physicalStatus" | "status">) => v.physicalStatus ?? v.status;

/**
 * Whether a DA may Start / Cancel a visit. Officers are not limited here. The visit's `user` (the DA's Frappe User) is
 * matched against the signed-in user, else the DA-ID when both sides have one. When neither is known (GET /visits sends no
 * `user` yet and /me no DA-ID), the DA may act: the list is already scoped to them and the backend checks the call.
 */
/**
 * Whether a visit is the signed-in user's own, by its `user` against their login ids (`mine`: user id, email), without
 * case. A visit with no user cannot be told apart, so it is kept rather than hidden.
 */
export function isOwnVisit(user: string | null | undefined, mine: readonly (string | null | undefined)[]): boolean {
  if (!user) return true;
  const u = user.toLowerCase();
  return mine.some((m) => !!m && m.toLowerCase() === u);
}

export const canActOnVisit = (v: Pick<VisitRecord, "daId" | "ownerUser">, isDA: boolean, me: { user?: string | null; daId?: string | null }) => {
  if (!isDA) return true;
  if (v.ownerUser && me.user) return v.ownerUser.toLowerCase() === me.user.toLowerCase();
  if (v.daId && me.daId) return v.daId === me.daId;
  return true;
};

/** Only a Planned or Confirmed visit can be checked in, on any date (today, overdue, upcoming or future). */
export const canStartVisit = (v: Pick<VisitRecord, "physicalStatus">) => v.physicalStatus === "Planned" || v.physicalStatus === "Confirmed";

export interface StartVisitRequest {
  /** Device position at check-in; left out when the browser could not get one. */
  gps?: { lat: number; lng: number; accuracy_m: number };
  /** The backend refuses a check-in without the farmer present. */
  farmer_present: true;
  /** Same id on a retry returns the visit already started instead of an error. */
  client_op_id: string;
}

/** POST /v1/da-services/visits/{id}/start: check in at the farm; the visit moves to In progress. */
export async function startVisit(visitId: string, body: StartVisitRequest): Promise<ApiVisit> {
  const res = await authRequest<{ data: ApiVisit }>(`/da-services/visits/${encodeURIComponent(visitId)}/start`, { method: "POST", body });
  return readVisit(res.data);
}

/** What the photo or document shows; the backend's evidence kinds. */
export const EVIDENCE_KINDS = ["Crop", "Land", "Animal", "Document"] as const;
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];

/** File types the backend takes (checked by extension and by content there too). */
export const EVIDENCE_ACCEPT = ".jpg,.jpeg,.png,.webp,.pdf";
export const EVIDENCE_MAX_MB = 10;

/** One stored piece of evidence on a visit. */
export interface VisitAttachment {
  name: string;
  /** Server path of the stored file, e.g. "/private/files/plot.jpg". */
  file: string;
  kind: EvidenceKind;
  content_hash: string;
  captured_at: string | null;
  gps: { lat: number | null; lng: number | null };
  sync_state: string;
}

/** Problem with a file before it is sent, or null when it can go. */
export function evidenceProblem(file: File): string | null {
  const ext = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "";
  if (!EVIDENCE_ACCEPT.split(",").includes(`.${ext}`)) return "Use a JPG, PNG, WEBP or PDF file.";
  if (file.size > EVIDENCE_MAX_MB * 1024 * 1024) return `The file is larger than ${EVIDENCE_MAX_MB} MB.`;
  return null;
}

/**
 * POST /v1/da-services/visits/{id}/attachments (multipart): geo-tagged evidence on an open or completed
 * visit. Sending the same bytes again returns the row already stored.
 */
export async function uploadVisitEvidence(visitId: string, { file, kind, gps }: { file: File; kind: EvidenceKind; gps?: { lat: number; lng: number } }): Promise<VisitAttachment> {
  const form = new FormData();
  form.append("file", file);
  form.append("kind", kind);
  if (gps) {
    form.append("lat", String(gps.lat));
    form.append("lng", String(gps.lng));
  }
  const res = await authRequest<{ data: VisitAttachment }>(`/da-services/visits/${encodeURIComponent(visitId)}/attachments`, { method: "POST", body: form });
  return res.data;
}

/** Evidence can be added while a visit is open or once it is complete; not after it is cancelled or missed. */
export const canAddEvidence = (v: Pick<VisitRecord, "physicalStatus">) =>
  ["Planned", "Confirmed", "In progress", "Physical Visit Complete"].includes(v.physicalStatus ?? "");

/** GET /visits/{id}: the visit with its status history and the evidence already stored. */
export interface ApiVisitDetail extends ApiVisit {
  timeline: { label: string; by: string | null; when: string | null; done: boolean }[];
  attachments: { file: string; kind: EvidenceKind; captured_at: string | null }[];
  outcome: string | null;
  next_action_type: string;
  next_action_date: string | null;
  /** "14:15:00"; null on a visit saved before the follow-up time was asked. */
  next_action_time?: string | null;
}

export async function fetchVisit(visitId: string): Promise<ApiVisitDetail> {
  const res = await authRequest<{ data: ApiVisitDetail }>(`/da-services/visits/${encodeURIComponent(visitId)}`);
  await loadKebeleNames([res.data.kebele]);
  return readVisit(res.data);
}

/** One question on a farmer's Advisory tab, with when it was saved and last changed. */
export interface FarmerAdvisoryQa extends AdvisoryQa {
  /** "2026-11-17 15:29:29.432267", server local time. */
  createdAt: string;
  /** Last change, e.g. when the answer was added; same format. */
  modifiedAt: string;
}

/** One question row of GET /farmers/{id}/advisory. */
interface ApiAdvisoryRow {
  question: string;
  answer: string | null;
  creation: string;
  modified: string;
}

/** A farmer's Advisory questions, newest first, as GET /farmers/{id}/advisory sends them. */
export async function listFarmerAdvisory(farmerId: string): Promise<FarmerAdvisoryQa[]> {
  const res = await authRequest<{ data: ApiAdvisoryRow[] }>(`/da-services/farmers/${encodeURIComponent(farmerId)}/advisory?limit=500`);
  return res.data.map((row) => ({ question: row.question, answer: row.answer ?? "", createdAt: row.creation, modifiedAt: row.modified }));
}

/** What happens next after a visit; a follow-up visit or task is created by the backend. */
export const NEXT_ACTION_TYPES = ["None", "Follow-up visit", "Task"] as const;
export type NextActionType = (typeof NEXT_ACTION_TYPES)[number];

export interface SubmitOutcomeRequest {
  purpose?: string;
  farmer_response?: string;
  observed?: string;
  advice_given?: string;
  inputs_actions?: string;
  /** A Task or Follow-up visit needs both `date` ("2026-11-17") and `time` ("14:15"); the backend has no default time. */
  next_action?: { type: NextActionType; note?: string; date?: string; time?: string };
  /** Advisory visits only: every question with its answer; this list replaces the one stored at planning. */
  advisory_qa?: AdvisoryQa[];
  /** Same id on a retry returns the completed visit instead of creating a second follow-up. */
  client_op_id: string;
}

/** Why a follow-up visit was not scheduled: another open visit already covers the same farmer and plot. */
export interface FollowUpSkipped {
  conflicting_visit_id: string;
  conflicting_visit_type?: string | null;
  conflicting_visit_status?: string | null;
  blocked_specializations?: string[];
  plot_ref?: string | null;
}

/** The closed visit, with what became of its follow-up. */
export interface SubmittedVisit extends ApiVisit {
  follow_up_task?: string | null;
  follow_up_visit?: string | null;
  /** Set when a Follow-up visit was asked for but not scheduled (the Task is still created); null otherwise. */
  follow_up_skipped?: FollowUpSkipped | null;
}

/** POST /visits/{id}/submit: closes the visit (Physical Visit Complete) and creates any follow-up. */
export async function submitVisitOutcome(visitId: string, body: SubmitOutcomeRequest): Promise<SubmittedVisit> {
  const res = await authRequest<{ data: SubmittedVisit }>(`/da-services/visits/${encodeURIComponent(visitId)}/submit`, { method: "POST", body });
  return readVisit(res.data);
}

/** What to tell the DA when the follow-up visit was skipped. */
export function followUpSkippedText(skipped: FollowUpSkipped): string {
  const about = [skipped.conflicting_visit_type, skipped.conflicting_visit_status].filter(Boolean).join(", ");
  return `The follow-up visit was not scheduled: visit ${skipped.conflicting_visit_id}${about ? ` (${about})` : ""} already covers this plot. The follow-up task was created.`;
}

/** The outcome is logged once the DA has checked in. */
export const canLogOutcome = (v: Pick<VisitRecord, "physicalStatus">) => v.physicalStatus === "In progress";

/** "2026-10-15T15:48:22.56" → "15 Oct, 15:48" (site-local time, shown as is). */
export const formatVisitTime = (iso: string | null) =>
  iso ? `${new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}, ${iso.slice(11, 16)}` : "";

/** Id for one device operation (client_op_id). randomUUID needs https or localhost; plain http falls back to time + random. */
export const newClientOpId = () => (typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);

/** The backend reschedules a Planned, Confirmed or Missed visit and cancels one not yet closed; it refuses the rest. */
export const canReschedule = (v: Pick<VisitRecord, "physicalStatus">) => ["Planned", "Confirmed", "Missed"].includes(v.physicalStatus ?? "");
export const canCancel = (v: Pick<VisitRecord, "physicalStatus">) => ["Planned", "Confirmed", "In progress"].includes(v.physicalStatus ?? "");

/**
 * POST /visits/{id}/reschedule. The old visit becomes Superseded; the answer is the NEW Planned visit
 * (its `rescheduled_from` points back).
 */
export async function rescheduleVisit(visitId: string, { date, time, reason }: { date: string; time: string; reason: string }): Promise<ApiVisit> {
  // Sent as scheduled_date + scheduled_time; the backend no longer takes date / time / scheduled_at.
  const body = { ...toSchedule(date, time), reason };
  const res = await authRequest<{ data: ApiVisit }>(`/da-services/visits/${encodeURIComponent(visitId)}/reschedule`, { method: "POST", body });
  return readVisit(res.data);
}

/** POST /visits/{id}/cancel. */
export async function cancelVisit(visitId: string, reason: string): Promise<ApiVisit> {
  const res = await authRequest<{ data: ApiVisit }>(`/da-services/visits/${encodeURIComponent(visitId)}/cancel`, { method: "POST", body: { reason } });
  return readVisit(res.data);
}

/** GET /reports/activity: one week of the DA's completed visits, compiled from their outcomes. */
export interface ActivityReportData {
  da_id: string;
  /** "2026-W42" */
  week: string;
  from: string;
  to: string;
  visits_completed: number;
  visits_planned: number;
  farmers_reached: number;
  advisories_issued: number;
  /** Stays 0 until grievances are linked to visits on the backend. */
  issues_raised: number;
  follow_ups: number;
  outcomes: { visit_id: string; farmer_id: string; farmer_name?: string | null; kebele: string | null; purpose: string; summary: string | null; completed_at: string | null }[];
}

/** `week` as "2026-W42"; the backend defaults to the current week. */
export async function fetchActivityReport(week?: string): Promise<ActivityReportData> {
  const query = week ? `?${new URLSearchParams({ week })}` : "";
  const res = await authRequest<{ data: ActivityReportData }>(`/da-services/reports/activity${query}`);
  return res.data;
}

/** The Visits page tiles, counted over the same visits as the table (the picked day, or all dates). */
export interface VisitTiles {
  /** Open visits (Planned, Confirmed or In progress) whose time has not passed yet. */
  planned: number;
  /** Open visits whose scheduled time has passed (planner_status "overdue" from GET /visits). */
  overdue: number;
  completed: number;
  missed: number;
  /** Completed on or before the scheduled day, of the completed visits that were scheduled; "—" without any. */
  onTimeRate: string;
}

/** Visits still to happen, as the backend's OPEN_STATES (DA Visit). */
const OPEN_STATES = ["Planned", "Confirmed", "In progress"];
const DONE_STATE = "Physical Visit Complete";

/**
 * The tiles for a list of visits: Planned (open: Planned, Confirmed, In progress, not yet due), Overdue (open and
 * past its time, as the backend says in planner_status), Completed (physical visit complete), Missed / rescheduled, and the on-time rate (completed on or before the scheduled day).
 */
export function visitTiles(visits: ApiVisit[]): VisitTiles {
  const scheduledDay = (v: ApiVisit) => v.scheduled_at?.slice(0, 10) ?? "";
  const done = visits.filter((v) => v.physical_status === DONE_STATE);
  const timed = done.filter((v) => v.scheduled_at && v.completed_at);
  const open = visits.filter((v) => OPEN_STATES.includes(v.physical_status));
  const overdue = open.filter((v) => v.planner_status === "overdue").length;
  const onTime = timed.filter((v) => v.completed_at!.slice(0, 10) <= scheduledDay(v)).length;
  return {
    planned: open.length - overdue,
    overdue,
    completed: done.length,
    // The backend's rule (GET /visits/summary): Missed, or a Missed visit since rescheduled (is_missed, now Superseded).
    missed: visits.filter((v) => v.physical_status === "Missed" || v.physical_status === "Rescheduled" || v.is_missed === 1).length,
    onTimeRate: timed.length ? `${Math.round((onTime / timed.length) * 100)}%` : "—",
  };
}
