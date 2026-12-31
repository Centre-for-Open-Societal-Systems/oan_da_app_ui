import { authRequest } from "@/features/auth";
import { ApiError } from "@/lib/api";

// DA profile and profile change requests (backend api/v1/profile_self.py, docs/api-da-screens.md 2.18).
// The profile is the DA's record as the DA Registry holds it. A change is sent as a change request: one section and
// one action per request, with the old and new value of each property. It waits as Pending and is approved or
// rejected from the Approvals inbox (features/workflow); there is no cancel, decide or detail call here.

/** The sections of a change request (backend profile_fields.SECTIONS and profile_lists.SECTIONS). */
export type ProfileSection = "Contact" | "Qualifications" | "Identity" | "Education records" | "Certificates" | "Family members" | "Photo";
/** The action of a request: "update" for Contact, Qualifications and Identity; "set" is for the Photo only. */
export type ProfileChangeAction = "add" | "update" | "delete" | "set";

/** One changed property of a request, with the value it had and the value asked for. */
export interface ProfileChange {
  property: string;
  old: unknown;
  new: unknown;
}

/**
 * The single fields a change request may change, with the section each is sent under (backend profile_fields.FIELDS).
 * Everything else on the profile is verified by Fayda, set by an assignment, or changed through its own list.
 */
export const PROFILE_EDIT_FIELDS = {
  mobile: "Contact",
  telegram: "Contact",
  email: "Contact",
  /** A DA_SPECIALISATION code, e.g. "CROP_PRODUCTION". */
  specialisation: "Qualifications",
  /** A DA_MARITAL_STATUS code. */
  marital_status: "Identity",
} as const satisfies Record<string, ProfileSection>;
export type ProfileEditField = keyof typeof PROFILE_EDIT_FIELDS;

/** A change request's state: it waits as Pending until it is approved or rejected in the Approvals inbox. */
export const CHANGE_REQUEST_STATUSES = ["Pending", "Approved", "Rejected", "Cancelled"] as const;
export type ChangeRequestStatus = (typeof CHANGE_REQUEST_STATUSES)[number];
/** Still waiting for a decision. A request from before the single Pending state reads "Pending Supervisor" or "Pending Administrator". */
export const isPendingChange = (status: string | null | undefined) => (status ?? "").startsWith("Pending");

/** A DA Profile Change Request row (backend services/profile.py FIELDS and serialize). */
export interface ChangeRequest {
  /** The request id, e.g. "DA-PCR-2026-0000012". */
  name: string;
  /** The portal User of the DA the request is about. */
  user?: string | null;
  da_id?: string | null;
  section?: ProfileSection | string;
  action?: ProfileChangeAction | string;
  status: ChangeRequestStatus | string;
  /** The state as the DA is told it, e.g. "Waiting for a decision". */
  status_label?: string | null;
  /** Who sent the request (a user id) and their name: the DA, or a Supervisor asking for them. */
  owner?: string | null;
  owner_name?: string | null;
  reason?: string | null;
  changes?: ProfileChange[];
  /** "Accepted", "Failed", "Not sent": whether the approved change reached the registry. */
  registry_sync_state?: string | null;
  registry_reference?: string | null;
  /** The registry's own two-stage decision on an applied change: "Pending", "Approved", "Rejected". */
  registry_approval?: string | null;
  registry_error?: string | null;
  applied_at?: string | null;
  client_op_id?: string | null;
  creation?: string;
  modified?: string;
  [field: string]: unknown;
}

/** A certificate on an education record. The file is fetched on demand with fetchProfileDocument(document_id). */
export interface ProfileCertificate {
  name: string;
  document_id: string;
}

/** One education record of the signed-in user. */
export interface ProfileQualification {
  id: string;
  /** A DA_EDUCATION_LEVEL code. */
  education_level?: string | null;
  passout_year?: number | string | null;
  is_main?: boolean | null;
  certificates?: ProfileCertificate[] | null;
}

export interface ProfileFamilyMember {
  id: string;
  name?: string | null;
  /** A DA_RELATIONSHIP code. */
  relationship?: string | null;
  /** ISO date. */
  date_of_birth?: string | null;
}

/** The signed-in user's own record as GET /profile/my_profile returns it (`profile`), coded fields as Master Data codes, areas as code and name. */
export interface DaProfile {
  da_id: string;
  full_name: string;
  mobile?: string | null;
  email?: string | null;
  language?: string | null;
  photo?: string | null;
  education_tier?: string | null;
  specialisation?: string | null;
  region?: string | null;
  zone?: string | null;
  woreda?: string | null;
  kebele?: string | null;
  active_status?: string | null;
  /** ISO date. */
  joined_at?: string | null;
  fayda_status?: string | null;
  salutation?: string | null;
  first_name?: string | null;
  father_name?: string | null;
  grandfather_name?: string | null;
  fayda_id?: string | null;
  gender?: string | null;
  marital_status?: string | null;
  birth_month_ec?: number | null;
  /** Ethiopian calendar month name, e.g. "Ginbot". */
  birth_month_name?: string | null;
  birth_year_ec?: number | null;
  telegram_number?: string | null;
  alternate_number?: string | null;
  position?: string | null;
  country?: string | null;
  region_name?: string | null;
  zone_name?: string | null;
  woreda_name?: string | null;
  kebele_name?: string | null;
  position_code?: string | null;
  /** Gregorian date of birth (ISO), as the registry form shows it. Not sent by my_profile yet; asked for. */
  birth_date?: string | null;
  passout_year?: number | string | null;
  home_address?: string | null;
  /** The DA-ID of the person this user reports to; the name is not in the response. */
  reports_to?: string | null;
  internal_record_id?: string | null;
  record_status?: string | null;
  last_approved_at?: string | null;
  last_approved_by?: string | null;
  source?: string | null;
  qualifications?: ProfileQualification[] | null;
  family_members?: ProfileFamilyMember[] | null;
  [field: string]: unknown;
}

/** GET /profile/my_profile: the registry profile, requests still in flight, and whether the record is active. */
export interface MyProfile {
  profile: DaProfile;
  /** Open here, or applied and still waiting for the registry's own approval. */
  pending_requests: ChangeRequest[];
  validation?: { record_found?: boolean; record_status?: string | null; is_active?: boolean } | null;
  /** GET /profile/agents/{da_id} only: whether the caller may send a change request for this DA (a Supervisor of the DA's Woreda). */
  can_request?: boolean;
}

/** A profile answer with its lists always present. */
function normaliseProfile(data: MyProfile): MyProfile {
  const profile = data.profile ?? ({} as DaProfile);
  return {
    ...data,
    profile: { ...profile, qualifications: profile.qualifications ?? [], family_members: profile.family_members ?? [] },
    pending_requests: data.pending_requests ?? [],
  };
}

/** The signed-in user's own registry profile, for every role; the backend finds the record from the token. */
export async function fetchMyProfile(): Promise<MyProfile> {
  return normaliseProfile((await authRequest<{ data: MyProfile }>("/da-services/profile/my_profile")).data);
}

/**
 * GET /profile/agents/{da_id}: another DA's registry profile, the same shape as my_profile (Supervisor, Executive and
 * Administrator, within their scope).
 */
export async function fetchAgentProfile(daId: string): Promise<MyProfile> {
  return normaliseProfile((await authRequest<{ data: MyProfile }>(`/da-services/profile/agents/${encodeURIComponent(daId)}`)).data);
}

/**
 * GET /profile/documents/{document_id}: a short-lived (about one hour) link to a certificate on the user's own record,
 * or with `daId` on that DA's record. Ask for it on every View and never cache it. 404 when the document is not on
 * that record.
 */
export async function fetchProfileDocument(documentId: string, daId?: string): Promise<{ da_id?: string; document_id: string; name?: string; url: string }> {
  const query = daId ? `?${new URLSearchParams({ da_id: daId })}` : "";
  return (await authRequest<{ data: { da_id?: string; document_id: string; name?: string; url: string } }>(`/da-services/profile/documents/${encodeURIComponent(documentId)}${query}`)).data;
}

/**
 * GET /documents/{document_id}?registry=da (backend PR #193): a short-lived link to a document of the DA Registry's
 * document store by its id alone, also one only uploaded for a request that still waits (not on a record yet).
 */
export async function fetchRegistryDocument(documentId: string): Promise<{ document_id: string; url: string }> {
  return (await authRequest<{ data: { document_id: string; url: string } }>(`/da-services/documents/${encodeURIComponent(documentId)}?registry=da`)).data;
}

/**
 * A file name the DA Registry's document store takes: it refuses a name with more than one dot ("Filename must contain
 * exactly one allowlisted extension"), which a phone or chat app often produces ("Image 2026-12-11 at 5.30.12 PM.jpeg").
 * The dots before the extension become "_"; a name without an extension is left as it is.
 */
export function uploadFileName(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? name : `${name.slice(0, dot).replace(/\./g, "_")}${name.slice(dot)}`;
}

/** The largest photo or certificate the backend takes (profile_lists.MAX_FILE_BYTES). */
export const PROFILE_UPLOAD_MAX_BYTES = 2 * 1024 * 1024;

/**
 * POST /profile/uploads (multipart `file`): stores a photo or certificate in the DA Registry document store and
 * answers its `document_id`. The file is not on the DA's record yet: a change request (section Photo or Certificates)
 * carries the id in `new`, and the record changes once that is approved. A file over 2 MB, of another type, or whose
 * content does not match its extension is refused with 400.
 */
export async function uploadProfileDocument(file: File): Promise<{ document_id: string; file_name: string; url?: string | null }> {
  const form = new FormData();
  form.append("file", file, uploadFileName(file.name));
  return (await authRequest<{ data: { document_id: string; file_name: string; url?: string | null } }>("/da-services/profile/uploads", { method: "POST", body: form })).data;
}

/** One row of GET /profile/certificates. */
export interface ProfileCertificateRow {
  /** The registry document; null while the certificate waits for verification or was rejected. */
  document_id: string | null;
  file_name?: string | null;
  /** The education record the certificate belongs to. */
  record_id?: string | null;
  status: "Verified" | "Pending verification" | "Rejected" | string;
  /** The change request that added it, when DA Services knows it. */
  change_request?: string | null;
  title?: string | null;
  issuer?: string | null;
  /** ISO dates. */
  issued_on?: string | null;
  expires_on?: string | null;
}

/**
 * GET /profile/certificates?da_id=: a DA's certificates. The ones on the registry record come first (Verified, with
 * the details DA Services keeps), then those still waiting for verification or rejected. `da_id` is required.
 */
export async function listProfileCertificates(daId: string): Promise<ProfileCertificateRow[]> {
  return (await authRequest<{ data: ProfileCertificateRow[] | null }>(`/da-services/profile/certificates?${new URLSearchParams({ da_id: daId })}`)).data ?? [];
}

/** GET /agents/{da_id}: a DA registry card, scope-checked. */
export async function fetchAgent(daId: string): Promise<Record<string, unknown>> {
  return (await authRequest<{ data: Record<string, unknown> }>(`/da-services/agents/${encodeURIComponent(daId)}`)).data;
}

/** What POST /profile/change-requests takes. */
export interface ChangeRequestInput {
  /**
   * The portal User of the DA the change is for: the signed-in user's own id on My Profile, the DA's `user` when a
   * Supervisor asks for them. The backend never takes it from the session.
   */
  userId: string;
  section: ProfileSection;
  action: ProfileChangeAction;
  changes: ProfileChange[];
  reason?: string;
  /** Resent on a retry, so the request is not created twice. */
  clientOpId: string;
}

/**
 * POST /profile/change-requests: one section and one action per request. A field outside the section, an empty or
 * invalid value is refused with 400 (`details` names the field).
 */
export async function submitChangeRequest({ userId, section, action, changes, reason, clientOpId }: ChangeRequestInput): Promise<ChangeRequest> {
  const body = { user_id: userId, section, action, changes, ...(reason ? { reason } : {}), client_op_id: clientOpId };
  return (await authRequest<{ data: ChangeRequest }>("/da-services/profile/change-requests", { method: "POST", body })).data;
}

/** One section of a request of several sections: its action and its changes. */
export interface ChangeRequestGroup {
  section: ProfileSection;
  action: ProfileChangeAction;
  changes: ProfileChange[];
}

/**
 * What a backend from before the grouped body (PR #193) answers to it: it looks for a top-level `section`, finds none
 * and refuses with "Unknown section: . Use one of …".
 */
const refusesGroups = (err: unknown) => err instanceof ApiError && err.status === 400 && /^Unknown section: \./.test(err.message);

/**
 * POST /profile/change-requests with several sections in one request (backend PR #193): `changes` is a list of groups,
 * `[{ section, action, changes: [{ property, old, new }] }]`, and one request is created for all of them. Each group is
 * checked like a request of that section alone.
 *
 * One section goes as the one-section body, which every backend takes. A backend that does not know the grouped body
 * yet (refusesGroups) gets one request per section instead, in the order given; each has its own id made from
 * `clientOpId`, so sending the same edit again does not create them twice. The last request made is answered.
 */
export async function submitChangeRequestGroups({ userId, groups, reason, clientOpId }: { userId: string; groups: ChangeRequestGroup[]; reason?: string; clientOpId: string }): Promise<ChangeRequest> {
  if (groups.length === 1) return submitChangeRequest({ userId, ...groups[0], reason, clientOpId });
  try {
    const body = { user_id: userId, changes: groups, ...(reason ? { reason } : {}), client_op_id: clientOpId };
    return (await authRequest<{ data: ChangeRequest }>("/da-services/profile/change-requests", { method: "POST", body })).data;
  } catch (err) {
    if (!refusesGroups(err)) throw err;
    let last: ChangeRequest | null = null;
    for (const [index, group] of groups.entries()) last = await submitChangeRequest({ userId, ...group, reason, clientOpId: `${clientOpId}:${index}` });
    if (!last) throw err;
    return last;
  }
}

/**
 * GET /profile/change-requests: the requests in the caller's scope, newest first, each with its `changes`. `status`
 * takes one state or several; `userId` keeps the requests about that DA's User.
 */
export async function listChangeRequests({ status, userId, limit = 50, start = 0 }: { status?: ChangeRequestStatus | readonly ChangeRequestStatus[]; userId?: string; limit?: number; start?: number } = {}): Promise<{ items: ChangeRequest[]; total: number }> {
  const query = new URLSearchParams({ limit: String(limit), start: String(start) });
  const statuses = typeof status === "string" ? [status] : (status ?? []);
  if (statuses.length) query.set("status", statuses.join(","));
  if (userId) query.set("user_id", userId);
  const res = await authRequest<{ data: ChangeRequest[]; meta?: { total?: number } }>(`/da-services/profile/change-requests?${query}`);
  return { items: res.data, total: res.meta?.total ?? res.data.length };
}

/**
 * One section of a request, as the backend sends its `changes` since backend PR #193 (a request may hold several
 * sections): `[{ section, action, changes: [{ property, old, new }] }]`. Before it the list was flat, with the section
 * and the action on the request itself.
 */
interface ProfileChangeGroup {
  section?: string | null;
  action?: string | null;
  changes?: ProfileChange[] | null;
}

const isGroup = (entry: unknown): entry is ProfileChangeGroup => !!entry && typeof entry === "object" && Array.isArray((entry as ProfileChangeGroup).changes);
const groupsOf = (request: ChangeRequest): ProfileChangeGroup[] => (Array.isArray(request.changes) ? (request.changes as unknown[]).filter(isGroup) : []);

/**
 * The request's changes as one flat list, whichever shape the backend sent (grouped by section, or flat); empty for a
 * row that carries none.
 */
const changesOf = (request: ChangeRequest): ProfileChange[] => {
  if (!Array.isArray(request.changes)) return [];
  return (request.changes as unknown[]).flatMap((entry) => (isGroup(entry) ? (entry.changes ?? []) : [entry as ProfileChange])).filter((c) => !!c && typeof c.property === "string");
};

/** The section(s) a request changes: its own `section`, else those of its groups ("Contact, Photo"); null when none is named. */
export const requestSection = (request: ChangeRequest): string | null => {
  if (request.section) return String(request.section);
  const sections = [...new Set(groupsOf(request).map((g) => g.section).filter((s): s is string => !!s))];
  return sections.length ? sections.join(", ") : null;
};

/** The request's action: its own `action`, else the first one its groups name; null when none is named. */
export const requestAction = (request: ChangeRequest): string | null =>
  request.action ? String(request.action) : (groupsOf(request).find((g) => g.action)?.action ?? null);

/** The properties a change request touches, for a one-line summary: "mobile, email". */
export const changedFields = (request: ChangeRequest): string[] => changesOf(request).map((c) => c.property);

/** Portal labels for the properties a change request may touch; a list property is named by its part before ":". */
export const PROFILE_FIELD_LABELS: Record<string, string> = {
  mobile: "Phone number",
  telegram: "Telegram number",
  email: "Email",
  specialisation: "Specialisation",
  marital_status: "Marital status",
  photo: "Profile photo",
  record: "Education record",
  certificates: "Certificate",
  family: "Family member",
};

/** "record:new", "certificates:<id>" and "family:new" are named by their list; any other property by its own name. */
export const profileFieldLabel = (field: string): string =>
  PROFILE_FIELD_LABELS[field] ??
  PROFILE_FIELD_LABELS[field.split(":")[0]] ??
  field
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());

/** A value as text: "—" when empty, a list record as "name: Abebe, relationship: SPOUSE". */
function asText(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "string") return v;
  if (typeof v !== "object" || Array.isArray(v)) return JSON.stringify(v);
  const parts = Object.entries(v).filter(([, value]) => value !== null && value !== undefined && value !== "");
  return parts.length ? parts.map(([key, value]) => `${key.replace(/_/g, " ")}: ${typeof value === "object" ? JSON.stringify(value) : String(value)}`).join(", ") : "—";
}

type NameOf = (property: string, value: unknown) => string | undefined;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "1990-03-12" as "12 Mar 1990"; anything else as sent. */
const dateText = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1] ?? m[2]} ${m[1]}` : iso;
};

/**
 * A row of a list (a certificate, the photo, a family member, an education record) as a reader's line: what it is
 * called and its details, "Diploma in Plant Science · scan.png · issued 2020". The ids the backend finds the row by
 * (document_id, record_id) are not shown. Null for a value that is not such a row, or that has nothing to show.
 */
function listRowText(property: string, value: unknown, nameOf: NameOf): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const field = (key: string) => (typeof row[key] === "string" && row[key].trim() ? row[key].trim() : typeof row[key] === "number" ? String(row[key]) : "");
  const coded = (key: string) => (field(key) ? nameOf(key, field(key)) || field(key) : "");
  const list = property.split(":")[0];
  let parts: string[];
  if (list === "certificates") {
    // The file name is told only beside a title: it is the title when there is none.
    parts = [field("title") || field("name"), field("title") && field("name") !== field("title") ? field("name") : "", field("issuer"), field("issued_on") ? `issued ${field("issued_on").slice(0, 4)}` : "", field("expires_on") ? `expires ${dateText(field("expires_on"))}` : ""];
  } else if (list === "photo") {
    // The file is named `name`, or `file_name` as the upload answers it.
    parts = [field("name") || field("file_name")];
  } else if (list === "family") {
    parts = [field("name"), coded("relationship"), field("date_of_birth") ? `born ${dateText(field("date_of_birth"))}` : ""];
  } else if (list === "record") {
    parts = [coded("education_level"), field("passout_year") ? `passed ${field("passout_year")}` : ""];
  } else {
    return null;
  }
  return parts.filter(Boolean).join(" · ") || null;
}

/**
 * Each changed property with its old and requested value as text. `nameOf` names a coded value (a specialisation,
 * marital status, relationship or education level code); without a name the value is shown as sent. A list row reads
 * as a line of its details (listRowText).
 */
export function changeRows(request: ChangeRequest, nameOf: NameOf = () => undefined): { field: string; label: string; from: string; to: string }[] {
  const shown = (property: string, value: unknown) => nameOf(property, value) || listRowText(property, value, nameOf) || asText(value);
  return changesOf(request).map(({ property, old, new: next }) => ({
    field: property,
    label: profileFieldLabel(property),
    from: shown(property, old),
    to: shown(property, next),
  }));
}

/** What the profile screen says when a call fails. */
export function describeProfileError(err: unknown): string {
  if (!(err instanceof ApiError)) return err instanceof Error ? err.message : "Could not load your profile.";
  switch (err.status) {
    case 401:
      return "Your session has ended, or the DA Registry did not accept it. Sign in again.";
    case 403:
      return "Your account is not bound to a DA-ID, so there is no registry profile to show.";
    case 404:
      // The backend says which case it is: no registry id on the account, or no such record.
      return err.message || "Your record was not found in the DA Registry.";
    case 502:
    case 503:
    case 504:
      return "The DA Registry is unavailable. Try again shortly.";
    default:
      if (err.code === "DA_REGISTRY_NOT_CONFIGURED") return "Your profile could not be loaded right now. Try again later.";
      if (err.code === "OPEN_REQUEST_EXISTS") return describeOpenRequest(err.message);
      return err.message;
  }
}

/**
 * What a form says when sending a change request (or uploading its file) fails. A 403 here is about the request
 * (the caller may not ask for this change, e.g. a Supervisor outside the DA's Woreda), not about the profile: the
 * backend's own reason is shown. Everything else reads as describeProfileError.
 */
export function describeChangeRequestError(err: unknown): string {
  if (err instanceof ApiError && err.status === 403) return err.message || "You are not allowed to send this change request.";
  return describeProfileError(err);
}

/**
 * The backend allows one open request per property. Its refusal names the user by their internal id ("User …@iam.internal
 * already has an open change request for mobile (DA-PCR-2026-0000084: Waiting for a decision). …"): this says the same
 * with the field's name and the request to finish first.
 */
function describeOpenRequest(message: string): string {
  const found = /open change request for (.+?) \((DA-PCR-[\w-]+)(?:: ([^)]+))?\)/.exec(message);
  if (!found) return "A request for this is already waiting for a decision. It must be approved or rejected before another can be sent.";
  const what = [...new Set(found[1].split(",").map((property) => profileFieldLabel(property.trim()).toLowerCase()))].join(", ");
  // An approved request stays open until the DA Registry applies it, so it also blocks a new one.
  if (/^approved/i.test(found[3] ?? "")) {
    return `The request for the ${what} (${found[2]}) is approved and waits to be applied in the DA Registry. Another one cannot be sent until then.`;
  }
  return `A request for the ${what} (${found[2]}) is already waiting for a decision. It must be approved or rejected before another can be sent.`;
}
