import { ApiError } from "@/lib/api";
import { newOperationId } from "@/lib/opId";
import { authRequest } from "@/features/auth";
import { newestFirst } from "@/lib/utils";
import type { Grievance, GrievanceCase, ThreadMessage } from "./types";

// DA Services proxies the external OAN Grievance Service: a DA sees their own tickets, a Supervisor their
// Woreda's, an Admin all. Reads fail with 503 when the service is down; a submit is then queued instead.
// Contract follows oan_da_app_services/postman/Grievance (staging da-backend-development).

// DA Services now returns the Grievance Service's payloads as sent (STG-530): list rows, the case (timeline envelope)
// and the options use the service's own field names. The readers below accept those and the older DA-shaped ones, and
// hand the screens the shapes below.
type Raw = Record<string, unknown>;
const rawObj = (v: unknown): Raw => (v && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : {});
const text = (...values: unknown[]): string | null => {
  for (const v of values) if (typeof v === "string" && v.trim()) return v;
  return null;
};
const numberOf = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

// --- GET /grievances/options (raise form dropdowns) -------------------------

/** A grievance type choice: `value` is submitted (as grievance_type), `label` is shown. */
export interface GrievanceTypeOption {
  value: string;
  label: string;
  /** The category it belongs to, when the service says. */
  category?: string;
}

/** A category choice: `value` is submitted (as service_category), `label` is shown. */
export interface GrievanceCategoryOption {
  value: string;
  label: string;
  /** Grievance types for this category; the form offers these as the grievance_type. */
  subcategories: GrievanceTypeOption[];
}

/** A status choice from /options: `status` is the code, `label` is shown. */
export interface GrievanceStatusOption {
  status: string;
  label: string;
}

export interface GrievanceOptions {
  categories: GrievanceCategoryOption[];
  /** Flat grievance-type list; used when the chosen category carries no subcategories (narrowed to it when the
   * types name their category). */
  grievanceTypes: GrievanceTypeOption[];
  statuses: GrievanceStatusOption[];
  /** Submitter type names from the service (e.g. "Individual Farmer", "Cooperative"), for the raise form. */
  submitterTypes: string[];
  /** Fewest characters the service takes for a description, when it says. */
  minDescriptionLength?: number;
}

/** Read a list of strings/objects into a name list, trying the given keys in order. */
function toNameList(list: unknown, keys: string[]): string[] {
  if (!Array.isArray(list)) return [];
  return list
    .map((v) => {
      if (typeof v === "string") return v;
      if (v && typeof v === "object") {
        for (const k of keys) {
          const val = (v as Record<string, unknown>)[k];
          if (val) return String(val);
        }
      }
      return "";
    })
    .filter(Boolean);
}

/** Grievance types as {value, label}: the service's {value, label, code}, or older {type_name} rows and plain names. */
function toTypeOptions(list: unknown): GrievanceTypeOption[] {
  if (!Array.isArray(list)) return [];
  return list
    .map((t): GrievanceTypeOption | null => {
      if (typeof t === "string") return t ? { value: t, label: t } : null;
      const r = rawObj(t);
      const value = text(r.value, r.type_name, r.label, r.code);
      if (!value) return null;
      return { value, label: text(r.label, r.type_name, r.value) ?? value, ...(text(r.service_category) ? { category: text(r.service_category)! } : {}) };
    })
    .filter((t): t is GrievanceTypeOption => !!t);
}

export async function fetchGrievanceOptions(): Promise<GrievanceOptions> {
  const raw = rawObj((await authRequest<{ data: unknown }>("/da-services/grievances/options")).data);
  // Categories: the service's service_categories {category_name, code, sort_order} in sort order, or the older
  // categories {value, label, subcategories}. The value is the category name: grievance types name their category by
  // it (service_category), and the create body sends it.
  const categoryList: unknown[] = Array.isArray(raw.service_categories) ? raw.service_categories : Array.isArray(raw.categories) ? raw.categories : [];
  const categories: GrievanceCategoryOption[] = categoryList
    .map((c, i) => {
      const r = rawObj(c);
      const value = text(r.category_name, r.value, r.name, r.label) ?? "";
      return { value, label: text(r.label, r.category_name, r.value, r.name) ?? value, subcategories: toTypeOptions(r.subcategories), order: numberOf(r.sort_order) ?? i };
    })
    .filter((c) => c.value)
    .sort((a, b) => a.order - b.order)
    .map((c) => ({ value: c.value, label: c.label, subcategories: c.subcategories }));
  const statuses: GrievanceStatusOption[] = Array.isArray(raw.statuses)
    ? raw.statuses
        .map((s: { status?: string; label?: string } | string) =>
          typeof s === "string" ? { status: s, label: s } : { status: String(s.status ?? ""), label: String(s.label ?? s.status ?? "") },
        )
        .filter((s: GrievanceStatusOption) => s.status && s.status !== "All")
    : [];
  return {
    categories,
    grievanceTypes: toTypeOptions(raw.grievance_types),
    statuses,
    minDescriptionLength: numberOf(raw.min_description_length) ?? undefined,
    // submitter_types are {code, type_name}; the create body sends the type name.
    submitterTypes: toNameList(raw.submitter_types, ["type_name", "label"]),
  };
}

// --- GET /grievances/summary (stat cards) -----------------------------------

/** One status card from /summary; `status` is the code the list filters by, `count` is the whole-dataset total. */
export interface GrievanceSummaryCard {
  status: string;
  label: string;
  order: number;
  /** 1 when the status is still open (not terminal). */
  is_open: number;
  /** 1 when the status is terminal (resolved/closed/rejected). */
  is_terminal: number;
  count: number;
}

export async function fetchGrievanceSummary(): Promise<GrievanceSummaryCard[]> {
  const cards = ((await authRequest<{ data: { cards?: GrievanceSummaryCard[] } }>("/da-services/grievances/summary")).data || {}).cards;
  return Array.isArray(cards) ? [...cards].sort((a, b) => a.order - b.order) : [];
}

// --- GET /grievances (list) -------------------------------------------------

/** One row of GET /grievances. */
export interface ApiGrievance {
  ticket_number: string;
  /** Same as ticket_number on the current backend; kept for older payloads. */
  ticket_id?: string;
  /** The service's status code (also the summary-card / filter key). */
  status: string;
  category: string;
  subject: string;
  /** Who raised it (the service records a name even for DA-assisted cases). */
  complainant_name?: string;
  /** Timestamp (the list sends "YYYY-MM-DD HH:mm:ss.ssssss", not strict ISO), or null. */
  created_at: string | null;
  updated_at?: string | null;
  /** Free-text location label (e.g. a Kebele name), or null. */
  location: string | null;
  /** The Farmer-ID a grievance raised for a farmer carries. Not in the list on backend develop yet; asked for. */
  farmer_id?: string | null;
  /** Geo code of the grievance's Woreda (administrative_hierarchy.woreda_id), for counts per Woreda. */
  woreda_code?: string | null;
  /** Geo code of the grievance's Kebele (administrative_hierarchy.kebele_id), for counts per Kebele. */
  kebele_code?: string | null;
  /** The original ticket's number, once an officer confirmed this one as a duplicate. */
  duplicate_of?: string | null;
}

/** Page size the API allows at most. */
export const GRIEVANCE_PAGE_MAX = 100;

/** What the Grievance Service sorts the list by; an unknown value sorts by `creation`. */
export type GrievanceSortBy = "creation" | "modified" | "ticket_number" | "status" | "sla_due_date" | "service_category" | "grievance_type" | "escalated";

/** The filters, search and order GET /grievances takes; each of them is applied by the Grievance Service. */
export interface ListGrievancesParams {
  page?: number;
  pageSize?: number;
  /** A status as the summary cards name it, e.g. "In Progress". */
  status?: string;
  /** A service category by name, e.g. "Inputs". */
  category?: string;
  /** A location as the rows carry it (a Kebele name, or the whole "Kebele, Woreda, Zone, Region"). */
  location?: string;
  /** "2026-12-20": the submitted-on window. */
  fromDate?: string;
  toDate?: string;
  /** Matches the subject, the ticket number and the submitter's name. */
  search?: string;
  /** The exact Farmer-ID the grievance was raised for. */
  farmerId?: string;
  /** Default: date submitted, newest first. */
  sortBy?: GrievanceSortBy;
  sortOrder?: "asc" | "desc";
}

/** One list row as the table reads it, from the service's row ({ticket_number, service_category, grievance_type_name,
 * submitter_name, creation, administrative_unit / administrative_hierarchy, farmer_id …}) or the older DA row. */
export function toApiGrievance(row: unknown): ApiGrievance {
  const r = rawObj(row);
  const place = rawObj(r.administrative_hierarchy);
  return {
    ticket_number: text(r.ticket_number, r.ticket_id) ?? "",
    ...(text(r.ticket_id) ? { ticket_id: text(r.ticket_id)! } : {}),
    status: text(r.status) ?? "",
    category: text(r.category, r.service_category) ?? "",
    subject: text(r.subject, r.grievance_type_name, r.description, r.grievance_type) ?? "",
    complainant_name: text(r.complainant_name, r.submitter_name, rawObj(r.submitter).name) ?? undefined,
    // The date shown as "Submitted on": the service's submitted_on, else when the row was created.
    created_at: text(r.submitted_on, r.created_at, r.creation),
    updated_at: text(r.updated_at, r.modified),
    location: text(r.location, r.administrative_unit, place.kebele, place.woreda),
    farmer_id: text(r.farmer_id, rawObj(r.submitter).farmer_id),
    ...(text(place.woreda_id) ? { woreda_code: text(place.woreda_id) } : {}),
    ...(text(place.kebele_id) ? { kebele_code: text(place.kebele_id) } : {}),
    ...(text(r.duplicate_of) ? { duplicate_of: text(r.duplicate_of) } : {}),
  };
}

export async function listGrievances(params: ListGrievancesParams = {}): Promise<{ items: ApiGrievance[]; total: number }> {
  const { page = 1, pageSize = 20, status, category, location, fromDate, toDate, search, farmerId, sortBy = "creation", sortOrder = "desc" } = params;
  // The order is the Grievance Service's own sort_by / sort_order: date submitted, newest first, unless asked otherwise.
  const query = new URLSearchParams({ page: String(page), page_size: String(pageSize), sort_by: sortBy, sort_order: sortOrder });
  // Sent only when set, matching the collection's pre-request script.
  const optional: Record<string, string | undefined> = { status, category, location, from_date: fromDate, to_date: toDate, search, farmer_id: farmerId };
  for (const [key, value] of Object.entries(optional)) if (value) query.set(key, value);
  // The service's {items, pagination: {total_count}}, or an older plain array with meta.total.
  const res = await authRequest<{ data: unknown; meta?: { total?: number } }>(`/da-services/grievances?${query}`);
  const data = rawObj(res.data);
  const rows: unknown[] = Array.isArray(res.data) ? res.data : Array.isArray(data.items) ? data.items : [];
  const total = numberOf(rawObj(data.pagination).total_count) ?? res.meta?.total ?? rows.length;
  return { items: rows.map(toApiGrievance), total };
}

/**
 * Every grievance matching the filters: GET /grievances page by page (GRIEVANCE_PAGE_MAX rows a call, the most the API
 * gives in one) until its total is reached or a page comes back empty. There is no limit on how many are read: whatever
 * the service holds for the caller is returned.
 */
export async function listEveryGrievance(params: Omit<ListGrievancesParams, "page" | "pageSize"> = {}): Promise<ApiGrievance[]> {
  const all: ApiGrievance[] = [];
  for (let page = 1; ; page++) {
    const { items, total } = await listGrievances({ ...params, page, pageSize: GRIEVANCE_PAGE_MAX });
    all.push(...items);
    if (items.length === 0 || all.length >= total) return all;
  }
}

// --- GET /grievances/{ticket_id} --------------------------------------------

/** GET /grievances/{ticket_id}. */
export interface ApiGrievanceDetail {
  ticket_number: string;
  ticket_id?: string;
  status: string;
  subject: string;
  description: string;
  category: string;
  /** The grievance type (the service calls it the subcategory). */
  subcategory: string | null;
  complainant_name: string;
  complainant_role: string;
  complainant_id: string;
  region: string | null;
  woreda: string | null;
  assigned_to: string | null;
  resolution: string | null;
  resolved_at: string | null;
  /** ISO date/time the SLA is due by, or null. */
  sla_due_date: string | null;
  /** 0-100; how much of the SLA window has been used, or null. */
  sla_consumed_percent: number | null;
  created_at: string | null;
  updated_at?: string | null;
  /** The detail echoes the timeline too; the modal also fetches /timeline for the same data. */
  timeline?: ApiGrievanceEvent[];
  /** The original ticket's number, once an officer confirmed this one as a duplicate. */
  duplicate_of?: string | null;
}

/** The case as the detail view reads it, from the service's timeline envelope ({description, service_category,
 * grievance_type_name, submitter {name, submitter_type}, sla {sla_due_date}, timeline …}) or the older DA detail. */
export function toApiGrievanceDetail(detail: unknown): ApiGrievanceDetail {
  const r = rawObj(detail);
  const submitter = rawObj(r.submitter);
  const sla = rawObj(r.sla);
  const place = rawObj(r.administrative_hierarchy);
  const timeline = toEvents(r.timeline);
  return {
    ticket_number: text(r.ticket_number, r.ticket_id) ?? "",
    ...(text(r.ticket_id) ? { ticket_id: text(r.ticket_id)! } : {}),
    status: text(r.status) ?? "",
    subject: text(r.subject, r.grievance_type_name, r.grievance_type) ?? "",
    description: text(r.description) ?? "",
    category: text(r.category, r.service_category) ?? "",
    subcategory: text(r.subcategory, r.grievance_type_name, r.grievance_type),
    complainant_name: text(r.complainant_name, submitter.name, r.submitter_name) ?? "",
    complainant_role: text(r.complainant_role, submitter.submitter_type, r.submitter_type) ?? "",
    complainant_id: text(r.complainant_id, submitter.farmer_id, r.farmer_id) ?? "",
    region: text(r.region, place.region),
    woreda: text(r.woreda, place.woreda),
    assigned_to: text(r.assigned_to, r.assigned_officer),
    resolution: text(r.resolution),
    resolved_at: text(r.resolved_at),
    sla_due_date: text(r.sla_due_date, sla.sla_due_date),
    sla_consumed_percent: numberOf(r.sla_consumed_percent) ?? numberOf(sla.sla_consumed_percent),
    created_at: text(r.submitted_on, r.created_at, r.creation) ?? timeline[0]?.timestamp ?? null,
    updated_at: text(r.updated_at, r.modified),
    timeline,
    ...(text(r.duplicate_of) ? { duplicate_of: text(r.duplicate_of) } : {}),
  };
}

export async function fetchGrievance(ticketId: string): Promise<ApiGrievanceDetail> {
  return toApiGrievanceDetail((await authRequest<{ data: unknown }>(`/da-services/grievances/${encodeURIComponent(ticketId)}`)).data);
}

/** One entry of GET /grievances/{ticket_id}/timeline. */
export interface ApiGrievanceEvent {
  timestamp: string;
  /** e.g. "created", "assigned", "resolved". */
  action: string;
  actor: string;
  detail: string;
}

/** Timeline entries from the service's {entry_type, body, author_name / author_role, created_on} or the older
 * {timestamp, action, actor, detail}. */
function toEvents(list: unknown): ApiGrievanceEvent[] {
  if (!Array.isArray(list)) return [];
  return list.map((e) => {
    const r = rawObj(e);
    return {
      timestamp: text(r.timestamp, r.created_on, r.creation) ?? "",
      action: text(r.action, r.entry_type) ?? "",
      actor: text(r.actor, r.author_name, r.author_role) ?? "",
      detail: text(r.detail, r.body) ?? "",
    };
  });
}

/** GET /grievances/{ticket}/timeline: the service's {ticket_number, timeline: […]} or an older plain list. */
export async function fetchGrievanceTimeline(ticketId: string): Promise<ApiGrievanceEvent[]> {
  const data = (await authRequest<{ data: unknown }>(`/da-services/grievances/${encodeURIComponent(ticketId)}/timeline`)).data;
  return toEvents(Array.isArray(data) ? data : rawObj(data).timeline);
}

// --- POST /grievances (create) ----------------------------------------------

export interface SubmitGrievanceRequest {
  subject: string;
  description: string;
  /** "Self" or "Farmer". */
  raised_for: string;
  /** The Farmer-ID; the backend refuses raised_for "Farmer" without it. */
  farmer_id?: string;
  submitter_type: string;
  submitter_name: string;
  contact_mobile: string;
  /** The submitter's email, when given (backend PR #202); left out when empty. */
  contact_email?: string;
  /** Area code (e.g. a Kebele code) the complaint is about. */
  administrative_area: string;
  /** Human label for that area (e.g. the Kebele name). */
  administrative_unit: string;
  /** A category value from /options. */
  service_category: string;
  /** A grievance type from the category's subcategories (or the flat grievance_types list). */
  grievance_type: string;
  desired_outcome: string;
  /** 1 when the submitter consented to data sharing, else 0. */
  consent_given: number;
  /** 1 to hide the submitter's identity, else 0. */
  is_anonymous: number;
  /** Same id on a retry is not queued twice while the service is down. */
  client_op_id?: string;
}

/** POST /grievances (201). `ticket_id` is null and `sync_state` "pending" when the service was down and it was queued. */
export interface SubmitGrievanceResult {
  ticket_id: string | null;
  ticket_number: string | null;
  sync_state: "synced" | "pending";
  queue_ref?: string;
  message?: string | null;
  /**
   * True when the Grievance Service filed the grievance as a sensitive one (its category is sensitive, e.g. staff
   * conduct): it is then opened only through the link the service sends the submitter, with the status PIN.
   */
  is_sensitive: boolean;
  /** The status PIN of a sensitive grievance, as the service sent it; null for any other grievance. */
  status_pin: string | null;
}

/** The service's flag as a boolean: true, 1, "1" or "true". */
const isTrue = (v: unknown) => v === true || v === 1 || v === "1" || (typeof v === "string" && v.trim().toLowerCase() === "true");

/** The `status_pin` of a create answer, sent as text or as digits. */
function statusPinOf(data: Raw): string | null {
  const v = data.status_pin;
  if (typeof v === "string" && v.trim()) return v.trim();
  return typeof v === "number" && Number.isFinite(v) ? String(v) : null;
}

/** Sent as the description when the submitter recorded a voice note instead of typing one. */
/** The Grievance Service's own form sends the same text for a grievance told in a voice recording. */
export const VOICE_NOTE_DESCRIPTION = "Voice grievance - please listen to the attached audio recording.";

/** Whether `file` is a voice note (MP3, the only audio type the Grievance Service accepts). */
export const isVoiceNote = (file: File) => /\.mp3$/i.test(file.name) || file.type === "audio/mpeg";

/**
 * The description to send. With a voice note attached the description is optional on the form, but the Grievance
 * Service still asks for `min` characters, so a short or empty one is completed with a line pointing to the voice note.
 */
export function grievanceDescription(text: string, hasVoiceNote: boolean, min: number): string {
  const typed = text.trim();
  if (!hasVoiceNote || typed.length >= min) return typed;
  return typed ? `${typed}. ${VOICE_NOTE_DESCRIPTION}` : VOICE_NOTE_DESCRIPTION;
}

const isOther = (o: { value: string; label: string }) => /^others?$/i.test(o.label.trim()) || /^others?$/i.test(o.value.trim());

/** The service's own "Other" category, when its list has one. */
export const otherCategoryOf = (options: GrievanceOptions | null | undefined): string | undefined => options?.categories.find(isOther)?.value;

/** The grievance types offered under a category: its subcategories, else the flat list narrowed to it when the types name their category. */
export function grievanceTypesOf(options: GrievanceOptions | null | undefined, category: string): { value: string; label: string }[] {
  const sub = options?.categories.find((c) => c.value === category)?.subcategories ?? [];
  if (sub.length > 0) return sub;
  const all = options?.grievanceTypes ?? [];
  const mine = all.filter((t) => t.category === category);
  return mine.length > 0 ? mine : all;
}

/**
 * The category and type to send. The category is always the one the form shows. With a voice note the type may stay
 * empty: the category's own "Other" type is then sent. A category without one still needs a type (type comes back
 * empty), and nothing is made up when the service's lists did not load.
 */
export function grievanceClassification(options: GrievanceOptions | null | undefined, category: string, type: string, hasVoiceNote: boolean): { category: string; type: string; typeLabel: string } {
  const types = grievanceTypesOf(options, category);
  const sentType = type || (hasVoiceNote ? types.find(isOther)?.value ?? "" : "");
  return { category, type: sentType, typeLabel: types.find((t) => t.value === sentType)?.label || sentType };
}

/**
 * POST /grievances: JSON, or multipart with the same fields plus `files` when evidence is attached (JPG, PNG, PDF, MP3
 * voice notes). The backend needs `client_op_id` with files so a retry does not file a second ticket.
 * With a voice note `skip_duplicate_check` is sent: voice grievances share one description, so the service's
 * duplicate check would take a new one for an earlier one.
 */
export async function submitGrievance(body: SubmitGrievanceRequest, files: readonly File[] = []): Promise<SubmitGrievanceResult> {
  let payload: SubmitGrievanceRequest | FormData = body;
  if (files.length) {
    const form = new FormData();
    for (const [key, value] of Object.entries({ ...body, client_op_id: body.client_op_id || newClientOpId() })) {
      if (value !== undefined && value !== null) form.append(key, String(value));
    }
    for (const f of files) form.append("files", f, f.name);
    if (files.some(isVoiceNote)) form.append("skip_duplicate_check", "1");
    payload = form;
  }
  const data = (await authRequest<{ data: Partial<SubmitGrievanceResult> }>("/da-services/grievances", { method: "POST", body: payload })).data || {};
  // DA Services answers with the Grievance Service's own create payload: a sensitive grievance carries is_sensitive
  // and its status PIN. The PIN is read only for a sensitive one.
  const sensitive = isTrue(rawObj(data).is_sensitive);
  return {
    ticket_id: data.ticket_id ?? data.ticket_number ?? null,
    ticket_number: data.ticket_number ?? data.ticket_id ?? null,
    sync_state: data.sync_state ?? "synced",
    queue_ref: data.queue_ref,
    message: data.message ?? null,
    is_sensitive: sensitive,
    status_pin: sensitive ? statusPinOf(rawObj(data)) : null,
  };
}

/** POST /grievances/sync/retry (OAN Administrator): replays failed grievance sync events, one by name or all when omitted. */
export async function retryGrievanceSync(eventName?: string): Promise<{ retried: string[]; count: number }> {
  return (await authRequest<{ data: { retried: string[]; count: number } }>("/da-services/grievances/sync/retry", { method: "POST", body: eventName ? { event_name: eventName } : {} })).data;
}

// --- helpers / mappers ------------------------------------------------------

/** Id for one submit (client_op_id). */
export const newClientOpId = newOperationId;

/** "Sep 20, 2026, 1:00 PM" in the viewer's time zone (the service sends UTC); "—" when missing. */
export function formatGrievanceTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}, ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`;
}

/**
 * An API ticket in the table's shape. The list carries no submitter, so that stays empty;
 * every API ticket counts as raised by a DA (the service records the signed-in DA or officer as complainant).
 */
export function toGrievance(g: ApiGrievance): Grievance {
  return {
    ticketId: g.ticket_number || g.ticket_id || "",
    farmerId: g.farmer_id?.trim() || "",
    title: g.subject,
    submitter: g.complainant_name ?? "",
    region: "",
    woreda: "",
    location: g.location ?? "",
    type: "",
    category: g.category,
    status: g.status,
    submittedAt: formatGrievanceTime(g.created_at),
    attachments: 0,
    responses: 0,
    raisedBy: "DA",
    fromApi: true,
    ...(g.duplicate_of ? { duplicateOf: g.duplicate_of } : {}),
  };
}

/**
 * Why a ticket cannot be shown, in words for the user: it is outside the caller's area (403) or does not exist (404).
 * Null for any other failure, which keeps its own message.
 */
export function ticketUnavailable(err: unknown): string | null {
  if (!(err instanceof ApiError)) return null;
  if (err.status === 403) return "You can't view this ticket: it is outside your area.";
  if (err.status === 404) return "This ticket was not found.";
  return null;
}

/** A ticket known only by its number (the original of a duplicate): the detail view fills the rest from the API. */
export const grievanceStub = (ticketId: string): Grievance =>
  toGrievance({ ticket_number: ticketId, status: "", category: "", subject: "", created_at: null, location: null });

/** Case view for an API ticket: its description and timeline as the thread, submitter + SLA from the detail. */
export function caseFromApi(grievance: Grievance, detail?: ApiGrievanceDetail, timeline: ApiGrievanceEvent[] = []): GrievanceCase {
  const createdAt = detail?.created_at ?? null;
  const submittedOn = createdAt ? new Date(createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : grievance.submittedAt;
  const events = (timeline.length > 0 ? timeline : detail?.timeline ?? []);
  // Each entry with its raw timestamp, so the thread can be sorted latest first.
  const entries: { ts: string | null | undefined; message: ThreadMessage }[] = [];
  if (detail) {
    entries.push({ ts: createdAt, message: {
      kind: "submission",
      id: "submission",
      author: detail.complainant_name || grievance.submitter || "Submitter",
      role: detail.complainant_role || "Submitter",
      at: formatGrievanceTime(createdAt),
      body: detail.description || detail.subject || grievance.title,
      attachments: [],
    } });
  }
  // The timeline's own "submission"/"created" entry is the block above; later events become thread lines.
  events
    .filter((e) => e.action !== "created" && e.action !== "submission")
    .forEach((e, i) => entries.push({ ts: e.timestamp, message: { kind: "event", id: `event-${i}`, action: e.action, actor: e.actor, at: formatGrievanceTime(e.timestamp), detail: e.detail } }));
  if (detail?.resolution) {
    entries.push({ ts: detail.resolved_at, message: { kind: "internal-note", id: "resolution", author: detail.assigned_to ?? "Grievance Service", role: "Resolution", at: formatGrievanceTime(detail.resolved_at), body: detail.resolution } });
  }
  // Latest first; an entry without a time goes after the dated ones.
  const thread = newestFirst(entries, (e) => e.ts).map((e) => e.message);

  const dueOn = detail?.sla_due_date ? formatGrievanceTime(detail.sla_due_date) : "—";
  return {
    grievance: detail
      ? {
          ...grievance,
          title: grievance.title || detail.subject,
          status: detail.status || grievance.status,
          category: detail.category || grievance.category,
          type: detail.subcategory ?? grievance.type,
          region: detail.region ?? grievance.region,
          woreda: detail.woreda ?? grievance.woreda,
          // "Submitted on" from the case itself (its submitted_on), else the list row's.
          submittedAt: createdAt ? formatGrievanceTime(createdAt) : grievance.submittedAt,
          ...(detail.duplicate_of || grievance.duplicateOf ? { duplicateOf: detail.duplicate_of || grievance.duplicateOf } : {}),
        }
      : grievance,
    thread,
    submitter: {
      name: detail?.complainant_name || grievance.submitter || "—",
      kind: detail?.complainant_role || "—",
      faydaId: detail?.complainant_id || "—",
      kebele: grievance.location || detail?.woreda || "—",
      channel: "DA Portal",
      submittedOn,
    },
    sla: { consumedPct: Math.max(0, Math.min(100, detail?.sla_consumed_percent ?? 0)), submittedOn, dueOn },
  };
}

/**
 * An Ethiopian mobile in the form the Grievance Service's Phone field accepts ("+251911234567"), or null when `input`
 * is not one. Takes 0911234567, 911234567, 251911234567 or +251 911 234 567 (Safaricom 07… too).
 */
export function toEthiopianMobile(input: string): string | null {
  const digits = input.replace(/[\s().-]/g, "");
  const m = digits.match(/^(?:\+?251|0)?([79]\d{8})$/);
  return m ? `+251${m[1]}` : null;
}

/**
 * Submitter details for a DA raising a grievance for themselves, from the registry record GET /me returns
 * (`agent`). The account name stands in when the record has no name; anything else missing comes back empty.
 */
export function selfSubmitter(agent: Record<string, unknown> | null | undefined, accountName = "") {
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  return {
    name: text(agent?.full_name) || accountName.trim(),
    mobile: text(agent?.phone) || text(agent?.mobile),
  };
}
