import { authRequest } from "@/features/auth";
import type { AppNotification } from "@/components/layout/NotificationsPanel";

interface ListResponse {
  data: AppNotification[];
  meta: { unread_count: number; limit: number; start: number };
}

export interface NotificationPage {
  items: AppNotification[];
  /** Unread across all of the user's notifications, not just this page: the bell badge. */
  unreadCount: number;
}

/**
 * The "mark read" calls still on their way. A list read waits for them, so a screen opened right after "Mark all read"
 * (the drawer's "View all notifications") does not read, and show, the state from before it (DA-525).
 */
const pendingReads = new Set<Promise<unknown>>();
function tracked<T>(write: Promise<T>): Promise<T> {
  pendingReads.add(write);
  const done = () => pendingReads.delete(write);
  write.then(done, done);
  return write;
}

/** GET /v1/da-services/notifications: the signed-in user's own notifications, newest first. */
export async function listNotifications({ unread = false, limit = 20, start = 0 } = {}): Promise<NotificationPage> {
  const query = new URLSearchParams({ limit: String(limit), start: String(start) });
  if (unread) query.set("unread", "1");
  // A failed write is reported by its own caller; the list is read either way.
  if (pendingReads.size) await Promise.allSettled([...pendingReads]);
  const res = await authRequest<ListResponse>(`/da-services/notifications?${query}`);
  return { items: res.data, unreadCount: res.meta.unread_count };
}

/** POST /notifications/{id}/read. Already-read rows are left as they are. */
export async function markNotificationRead(id: string): Promise<void> {
  await tracked(authRequest(`/da-services/notifications/${encodeURIComponent(id)}/read`, { method: "POST" }));
}

/** POST /notifications/read-all. */
export async function markAllNotificationsRead(): Promise<void> {
  await tracked(authRequest("/da-services/notifications/read-all", { method: "POST" }));
}

/**
 * Where a notification's link opens in the portal. The backend points a waiting profile change at
 * "/profile/change-requests/<request>", a page the portal does not have: such a request is decided in the Approvals
 * inbox, so the link opens that with the request selected (its details on the right). A follow-up task is pointed at
 * "/tasks/<task>", which the portal does not have either: follow-ups are worked from Field Visits. Any other link is
 * used as sent.
 */
export function notificationRoute(href: string): string {
  if (/^\/tasks(\/|$)/.test(href)) return "/visits";
  const found = /^\/profile\/change-requests(?:\/([^/?#]+))?/.exec(href);
  if (!found) return href;
  return found[1] ? `/approvals?${new URLSearchParams({ request: decodeURIComponent(found[1]) })}` : "/approvals";
}

/** The notification kind the broadcast engine writes when a message reaches this user. */
export const BROADCAST_KIND = "Broadcast";

export interface BroadcastList {
  /** The user's received broadcasts, newest first. */
  items: AppNotification[];
  /** Unread broadcasts in this list (for a "new broadcasts" badge). */
  unreadCount: number;
}

/**
 * The signed-in user's received broadcasts (notifications of kind "Broadcast"), newest first.
 *
 * Read-only: there is no API to create a broadcast — the backend writes these rows on its own
 * events. The notifications endpoint has no server-side kind filter, so one page (default the
 * API max, 100) is fetched and filtered here. Follow-up: add a `kind=Broadcast` query param
 * to GET /notifications so older broadcasts past the first page are reachable.
 */
export async function listBroadcasts({ limit = 100 } = {}): Promise<BroadcastList> {
  const { items } = await listNotifications({ limit });
  const broadcasts = items.filter((n) => n.kind === BROADCAST_KIND);
  return { items: broadcasts, unreadCount: broadcasts.filter((n) => !n.read).length };
}

export type BroadcastScope = "all" | "region" | "zone" | "woreda" | "kebele";
/** The channels of the Broadcast form, as the backend names them. */
export type BroadcastChannel = "in_app" | "sms" | "telegram";
/** Who a broadcast is for, as the Recipients field of the form offers and the backend records. */
export type BroadcastRecipientGroup = "Development Agents" | "Farmers";
/** How far the backend's background jobs are with a broadcast. */
export type BroadcastDeliveryStatus = "Queued" | "Sending" | "Completed" | "Failed";
/** A DA's broadcast waits for the Supervisor (Pending); any other sender's is Approved as it is created. */
export type BroadcastApprovalStatus = "Pending" | "Approved" | "Rejected";

/** The most files one broadcast takes (backend MAX_BROADCAST_EVIDENCE_FILES). */
export const BROADCAST_EVIDENCE_MAX_FILES = 5;

/** A file sent with a broadcast. Its link is asked for when it is opened (fetchBroadcastDocument). */
export interface BroadcastEvidence {
  documentId: string;
  fileName: string;
}

type EvidenceRow = { document_id: string; file_name?: string | null };
/** `evidence` as the backend sends it; a backend from before it kept files sends none. */
const evidenceOf = (rows?: EvidenceRow[] | null): BroadcastEvidence[] => (rows ?? []).map((e) => ({ documentId: e.document_id, fileName: e.file_name ?? "" }));

/**
 * GET /documents/{document_id}?registry=da-services: a short-lived link to a file sent with a broadcast. Whoever may
 * read the broadcast may open its files.
 */
export async function fetchBroadcastDocument(documentId: string): Promise<{ document_id: string; url: string }> {
  return (await authRequest<{ data: { document_id: string; url: string } }>(`/da-services/documents/${encodeURIComponent(documentId)}?registry=da-services`)).data;
}

/** One broadcast as the backend recorded it: what it said, the area it went to and how many DAs received it. */
export interface BroadcastRecord {
  id: string;
  /** The id the send returned. A recipient's notification names it in its `event` (see broadcastEvent). */
  broadcastId: string;
  title: string;
  body: string | null;
  source: string | null;
  scope: BroadcastScope;
  /** The code of the Region, Zone, Woreda or Kebele it went to (show its name on screen); null when it went to every DA. */
  scopeValue: string | null;
  /** The area it went to, level by level: the level picked and the levels above it hold a code, the rest are null. */
  area: Record<Exclude<BroadcastScope, "all">, string | null>;
  recipientGroup: BroadcastRecipientGroup | null;
  channels: BroadcastChannel[];
  /** For farmers it is 0 until the backend's job has listed them. */
  recipients: number;
  /** null on a broadcast recorded before the backend kept a status. */
  deliveryStatus: BroadcastDeliveryStatus | null;
  /** null on a backend from before broadcasts were approved. */
  approvalStatus: BroadcastApprovalStatus | null;
  /** true when the signed-in user may send it now: approved, not sent yet, and theirs to send (owner, the owner's Supervisor or an Admin). */
  canSend: boolean;
  /** true when the signed-in user sent it. */
  sentByMe: boolean;
  at: string;
  /** The files sent with it; empty when there are none. */
  evidence: BroadcastEvidence[];
}

/**
 * Where a broadcast that has not gone out stands: waiting for the Supervisor, rejected, or approved and waiting for
 * the signed-in user's Send. null once it is sent (delivery has a status), and for one the user cannot send.
 */
export function broadcastApprovalLabel(b: Pick<BroadcastRecord, "approvalStatus" | "deliveryStatus" | "canSend">): "Pending approval" | "Rejected" | "Ready to send" | null {
  if (b.deliveryStatus) return null;
  if (b.approvalStatus === "Pending") return "Pending approval";
  if (b.approvalStatus === "Rejected") return "Rejected";
  return b.canSend ? "Ready to send" : null;
}

/** The `event` of the notification a recipient got for this broadcast. */
export const broadcastEvent = (b: BroadcastRecord): string => `broadcast:${b.broadcastId}`;

/** The lowest level an area fills, and its code: where the broadcast went. "all" when no level is filled. */
function narrowestLevel(area: BroadcastRecord["area"]): Pick<BroadcastRecord, "scope" | "scopeValue"> {
  const scope = (["kebele", "woreda", "zone", "region"] as const).find((level) => area[level]);
  return scope ? { scope, scopeValue: area[scope] } : { scope: "all", scopeValue: null };
}

/**
 * GET /v1/da-services/broadcasts: the broadcasts the signed-in user may read, newest first, whoever sent them. The
 * backend limits them to the user's own areas (an Admin reads all).
 */
export async function listBroadcastRecords({ limit = 100, start = 0 } = {}): Promise<{ items: BroadcastRecord[]; total: number }> {
  interface Row {
    id: string;
    broadcast_id: string;
    title: string;
    body: string | null;
    source: string | null;
    region: string | null;
    zone: string | null;
    woreda: string | null;
    kebele: string | null;
    recipient_group: BroadcastRecipientGroup | null;
    channels: BroadcastChannel[];
    recipients: number;
    delivery_status: BroadcastDeliveryStatus | null;
    approval_status?: BroadcastApprovalStatus | null;
    can_send?: boolean | null;
    sent_by_me: boolean;
    at: string;
    evidence?: EvidenceRow[] | null;
  }
  const query = new URLSearchParams({ limit: String(limit), start: String(start) });
  const res = await authRequest<{ data: Row[]; meta: { total: number } }>(`/da-services/broadcasts?${query}`);
  return {
    items: res.data.map((r) => ({
      id: r.id,
      broadcastId: r.broadcast_id,
      title: r.title,
      body: r.body,
      source: r.source,
      ...narrowestLevel(r),
      area: { region: r.region, zone: r.zone, woreda: r.woreda, kebele: r.kebele },
      recipientGroup: r.recipient_group,
      channels: r.channels,
      recipients: r.recipients,
      deliveryStatus: r.delivery_status || null,
      approvalStatus: r.approval_status || null,
      canSend: r.can_send === true,
      sentByMe: r.sent_by_me,
      at: r.at,
      evidence: evidenceOf(r.evidence),
    })),
    total: res.meta.total,
  };
}

export interface BroadcastResult {
  broadcastId: string;
  /** How many DAs it is for; 0 for farmers, who are counted in the background. */
  recipients: number;
  /** The files the backend stored with it. */
  evidence: BroadcastEvidence[];
  /** "Pending" for a DA's broadcast: saved, and sent only after the Supervisor approves it. */
  approvalStatus: BroadcastApprovalStatus | null;
}

/** POST /notifications/broadcast and its /send answer in the same shape. */
interface BroadcastSaved {
  broadcast_id: string;
  recipients: number;
  approval_status?: BroadcastApprovalStatus | null;
  delivery_status?: BroadcastDeliveryStatus | null;
  can_send?: boolean | null;
  evidence?: EvidenceRow[] | null;
}

/** A broadcast after its Send: how far the delivery is, and that it cannot be sent again. */
export type SentBroadcast = Pick<BroadcastRecord, "broadcastId" | "recipients" | "approvalStatus" | "deliveryStatus" | "canSend">;

/**
 * POST /notifications/broadcast/{broadcast_id}/send: sends an approved broadcast, once. For its owner, the owner's
 * Supervisor or an Admin; anyone else is a 403, one not approved or already sent a 400. When someone other than the
 * owner sends it, the backend tells the owner it is live.
 */
export async function sendApprovedBroadcast(broadcastId: string): Promise<SentBroadcast> {
  const { data } = await authRequest<{ data: BroadcastSaved }>(`/da-services/notifications/broadcast/${encodeURIComponent(broadcastId)}/send`, { method: "POST" });
  return { broadcastId: data.broadcast_id, recipients: data.recipients, approvalStatus: data.approval_status || null, deliveryStatus: data.delivery_status || null, canSend: data.can_send === true };
}

interface BroadcastInput {
  title: string;
  body?: string;
  href?: string;
  /** The signal source chosen on the form; recipients see it as the notification's tag. */
  source?: string;
  /** The Recipients and Channels picked on the form; the backend keeps them on the broadcast's record. */
  recipientGroup?: BroadcastRecipientGroup;
  channels?: BroadcastChannel[];
  /** Evidence sent with the broadcast: photos or PDFs, BROADCAST_EVIDENCE_MAX_FILES at most. */
  files?: File[];
}

/**
 * Every call is a new broadcast. The backend saves it and answers at once; its background jobs deliver it. A DA's is
 * saved as Pending instead and delivered only after the Supervisor approves it and it is sent (sendApprovedBroadcast).
 * Without files the body is JSON. With files it is multipart: the same fields as form fields (`channels` as a JSON
 * list) and each file as a `files` part.
 */
async function sendBroadcast(input: BroadcastInput, scope: BroadcastScope, scopeValue: string | null): Promise<BroadcastResult> {
  const fields: Record<string, string | string[] | undefined> = {
    title: input.title,
    body: input.body ?? "",
    href: input.href ?? "/notifications",
    source: input.source,
    ...(input.recipientGroup ? { recipient_group: input.recipientGroup } : {}),
    ...(input.channels?.length ? { channels: input.channels } : {}),
    // The area goes by its level's own name (region, zone, woreda or kebele); no level reaches every DA.
    ...(scope !== "all" && scopeValue ? { [scope]: scopeValue } : {}),
  };
  const files = input.files ?? [];
  let body: FormData | typeof fields = fields;
  if (files.length) {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) {
      if (value !== undefined) form.append(key, typeof value === "string" ? value : JSON.stringify(value));
    }
    for (const file of files) form.append("files", file);
    body = form;
  }
  const res = await authRequest<{ data: BroadcastSaved }>("/da-services/notifications/broadcast", { method: "POST", body });
  return { broadcastId: res.data.broadcast_id, recipients: res.data.recipients, evidence: evidenceOf(res.data.evidence), approvalStatus: res.data.approval_status || null };
}

/**
 * POST /da-services/notifications/broadcast to the narrowest area picked: a Woreda, else a Zone, else a Region, else every
 * DA (no area sent). For the Admin and the Communications Officer, whose Region / Zone / Woreda are optional on the form; the
 * backend checks the area is inside the sender's grant.
 */
export function broadcastToArea(input: BroadcastInput & { region?: string | null; zone?: string | null; woreda?: string | null }): Promise<BroadcastResult> {
  if (input.woreda) return sendBroadcast(input, "woreda", input.woreda);
  if (input.zone) return sendBroadcast(input, "zone", input.zone);
  if (input.region) return sendBroadcast(input, "region", input.region);
  return sendBroadcast(input, "all", null);
}

/**
 * POST /da-services/notifications/broadcast — send an in-app broadcast to every DA in a Woreda.
 *
 * Roles: Communications Officer / Admin, and the Woreda must be inside the caller's scope. A DA broadcasts to a Kebele instead
 * (broadcastToKebele).
 *
 * woreda is the Woreda CODE from Master Data (e.g. "ET120205"), never its name: RBAC woreda_scope holds area
 * codes, and recipients are matched on them exactly. A Woreda with no active DA is a 400.
 */
export function broadcastToWoreda(input: BroadcastInput & { woredaCode: string }): Promise<BroadcastResult> {
  return sendBroadcast(input, "woreda", input.woredaCode);
}

/**
 * POST /da-services/notifications/broadcast with a kebele: a DA's broadcast to the DAs posted to one of their own
 * Kebeles (an Effective Kebele assignment, listed on /me as `kebeles`). Any other Kebele, or a wider scope, is a 403.
 */
export function broadcastToKebele(input: BroadcastInput & { kebeleCode: string }): Promise<BroadcastResult> {
  return sendBroadcast(input, "kebele", input.kebeleCode);
}
