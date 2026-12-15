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

/** One broadcast the signed-in user sent: what it said, the area it went to and how many DAs received it. */
export interface SentBroadcast {
  id: string;
  title: string;
  body: string | null;
  source: string | null;
  scope: BroadcastScope;
  /** The code of the Region, Zone, Woreda or Kebele it went to (show its name on screen); null when it went to every DA. */
  scopeValue: string | null;
  /** The area it went to, level by level: the level picked and the levels above it hold a code, the rest are null. */
  area: Record<Exclude<BroadcastScope, "all">, string | null>;
  /** Who it was for; null on a backend that does not record it yet. */
  recipientGroup: BroadcastRecipientGroup | null;
  /** The channels it went out on; empty on a backend that does not record them yet. */
  channels: BroadcastChannel[];
  recipients: number;
  at: string;
}

export interface SentBroadcastList {
  /** The user's own broadcasts, newest first. */
  items: SentBroadcast[];
  /** All of them, not just this page. */
  total: number;
  /** false while the backend does not have the sent list yet: there is nothing to show, not an empty list. */
  supported: boolean;
}

/**
 * GET /v1/da-services/notifications?sent=1: the broadcasts the signed-in user created, newest first. A sender is not a
 * recipient of their own broadcast, so it is never in their bell; this is where they see it.
 *
 * A backend from before this list ignores `sent` and answers with the user's notifications. Those rows have no
 * recipient count and the meta has no total, so that answer is told apart here and never shown as sent broadcasts.
 */
export async function listSentBroadcasts({ limit = 100, start = 0 } = {}): Promise<SentBroadcastList> {
  interface Row {
    id: string;
    title: string;
    body?: string | null;
    source?: string | null;
    scope?: string | null;
    scope_value?: string | null;
    region?: string | null;
    zone?: string | null;
    woreda?: string | null;
    kebele?: string | null;
    recipient_group?: BroadcastRecipientGroup | null;
    channels?: BroadcastChannel[] | null;
    recipients?: number | null;
    at: string;
  }
  const query = new URLSearchParams({ sent: "1", limit: String(limit), start: String(start) });
  const res = await authRequest<{ data: Row[]; meta: { total?: number } }>(`/da-services/notifications?${query}`);
  if (typeof res.meta?.total !== "number") return { items: [], total: 0, supported: false };
  return {
    items: res.data.map((r) => ({
      id: r.id,
      title: r.title,
      body: r.body ?? null,
      source: r.source ?? null,
      scope: (r.scope ?? "all") as BroadcastScope,
      scopeValue: r.scope_value ?? null,
      area: { region: r.region ?? null, zone: r.zone ?? null, woreda: r.woreda ?? null, kebele: r.kebele ?? null },
      recipientGroup: r.recipient_group ?? null,
      channels: r.channels ?? [],
      recipients: r.recipients ?? 0,
      at: r.at,
    })),
    total: res.meta.total,
    supported: true,
  };
}

export interface BroadcastResult {
  /** Echoes the client_op_id the send used. */
  broadcastId: string;
  /** true when this client_op_id was already sent — nothing new was created. */
  duplicate: boolean;
  /** How many DAs received it. */
  recipients: number;
  /** The code of the Woreda or Kebele it went to; show the name on screen. */
  scopeValue: string;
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
  clientOpId?: string;
}

async function sendBroadcast(input: BroadcastInput, scope: BroadcastScope, scopeValue: string | null): Promise<BroadcastResult> {
  interface Resp {
    data: { broadcast_id: string; duplicate: boolean; recipients: number; scope: string; scope_value: string };
  }
  const res = await authRequest<Resp>("/da-services/notifications/broadcast", {
    method: "POST",
    body: {
      title: input.title,
      body: input.body ?? "",
      href: input.href ?? "/notifications",
      source: input.source,
      ...(input.recipientGroup ? { recipient_group: input.recipientGroup } : {}),
      ...(input.channels?.length ? { channels: input.channels } : {}),
      scope,
      ...(scopeValue ? { scope_value: scopeValue } : {}),
      client_op_id: input.clientOpId ?? crypto.randomUUID(),
    },
  });
  return { broadcastId: res.data.broadcast_id, duplicate: res.data.duplicate, recipients: res.data.recipients, scopeValue: res.data.scope_value };
}

/**
 * POST /da-services/notifications/broadcast to the narrowest area picked: a Woreda, else a Zone, else a Region, else every
 * DA ("all"). For the Admin and the Communications Officer, whose Region / Zone / Woreda are optional on the form; the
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
 * scope_value is the Woreda CODE from Master Data (e.g. "ET120205"), never its name: RBAC woreda_scope holds area
 * codes, and recipients are matched on them exactly. A Woreda with no active DA is a 400. client_op_id makes the
 * call idempotent — the same id returns the first result with duplicate=true instead of sending again.
 */
export function broadcastToWoreda(input: BroadcastInput & { woredaCode: string }): Promise<BroadcastResult> {
  return sendBroadcast(input, "woreda", input.woredaCode);
}

/**
 * POST /da-services/notifications/broadcast with scope "kebele": a DA's broadcast to the DAs posted to one of their own
 * Kebeles (an Effective Kebele assignment, listed on /me as `kebeles`). Any other Kebele, or a wider scope, is a 403.
 */
export function broadcastToKebele(input: BroadcastInput & { kebeleCode: string }): Promise<BroadcastResult> {
  return sendBroadcast(input, "kebele", input.kebeleCode);
}
