import { authRequest } from "@/features/auth";

// Farmer gatherings on DA Services (backend docs/gatherings-frontend.md): a DA invites 1-20 farmers to one meeting.
// The server stamps the address and region / zone / woreda / kebele from the DA's kebele assignment, so the page sends
// only the venue, an optional landmark and an optional map pin.

/** A gathering invites at most this many farmers. */
export const MAX_GATHERING_FARMERS = 20;

/** One invitee. The server does not look the farmer up; one sent without a phone is invited but gets no SMS. */
export interface GatheringFarmer {
  /** Farmer ID (`FR-…`). */
  farmer_id: string;
  farmer_name: string;
  phone?: string;
}

/** Body of POST /v1/da-services/gatherings. */
export interface PlanGatheringRequest {
  /** Frappe User (email) of the DA the gathering belongs to. Required, no session fallback. */
  user: string;
  title: string;
  purpose?: string;
  /** Site-local "2026-11-20 09:00:00", no offset. */
  scheduled_at: string;
  location: { name: string; landmark?: string; lat?: number; lng?: number };
  farmers: GatheringFarmer[];
  /** Default true. SMS rows are queued; the gateway is not wired yet. */
  notify_farmers_sms: boolean;
  /** Same id on a retry returns the gathering already created. */
  client_op_id?: string;
}

/** The planned gathering (subset the portal shows). */
export interface PlannedGathering {
  /** Gathering id. */
  name: string;
  status: string;
  scheduled_at: string;
  title?: string;
  location?: { name?: string; landmark?: string; address?: string };
  /** sms_status: Queued, or Skipped for a farmer without a valid mobile number. */
  attendees?: { farmer_id: string; farmer_name: string; phone?: string | null; sms_status?: string | null }[];
}

/** POST /v1/da-services/gatherings (201, status Planned). */
export async function planGathering(body: PlanGatheringRequest): Promise<PlannedGathering> {
  const res = await authRequest<{ data: PlannedGathering }>("/da-services/gatherings", { method: "POST", body });
  return res.data;
}

/** One row of GET /v1/da-services/gatherings: the gathering plus the visit-shaped keys the Visit Planner reads. */
export interface ApiGathering {
  /** Gathering id. */
  name: string;
  /** The card name on the planner (a gathering has no farmer_name). */
  title: string;
  purpose?: string | null;
  /** Planned / Completed / Cancelled. */
  status: string;
  /** "2026-11-20T09:00:00", server local time. */
  scheduled_at: string;
  /** The portal User the gathering is planned for (its DA); a DA's planner shows only their own. */
  user?: string | null;
  da_id?: string | null;
  kebele?: string | null;
  visit_type: "Gathering";
  /** Same as status. */
  physical_status: string;
  /** Same as status. */
  ui_status: string;
  /** completed / overdue (Planned and past) / scheduled. */
  planner_status?: "scheduled" | "completed" | "overdue";
  location?: { name?: string | null; address?: string | null; landmark?: string | null; lat?: number | null; lng?: number | null };
}

export interface GatheringQuery {
  /** One day, "2026-11-20". Wins over from/to. */
  date?: string;
  /** Sent together with `to`; the backend ignores a single one. */
  from?: string;
  to?: string;
  status?: string;
  da_id?: string;
  limit?: number;
  start?: number;
}

/** GET /v1/da-services/gatherings: gatherings the caller may see, earliest first. List rows carry no attendees. */
export async function listGatherings(q: GatheringQuery = {}): Promise<ApiGathering[]> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(q)) if (value !== undefined && value !== "") query.set(key, String(value));
  if (!query.has("from") || !query.has("to")) {
    query.delete("from");
    query.delete("to");
  }
  const res = await authRequest<{ data: ApiGathering[] | null }>(`/da-services/gatherings?${query}`);
  return res.data ?? [];
}

/** GET /gatherings/{id}: the gathering with its invitees (list rows carry none). */
export interface ApiGatheringDetail extends ApiGathering {
  completed_at?: string | null;
  /** sms_status: Queued until the SMS gateway is wired. */
  attendees?: { farmer_id: string; farmer_name: string; phone: string; sms_status?: string | null }[];
}

/** GET /v1/da-services/gatherings/{id}: one gathering with its attendees. */
export async function fetchGathering(id: string): Promise<ApiGatheringDetail> {
  const res = await authRequest<{ data: ApiGatheringDetail }>(`/da-services/gatherings/${encodeURIComponent(id)}`);
  return res.data;
}

/** POST /v1/da-services/gatherings/{id}/complete: Planned -> Completed (400 when already Completed or Cancelled). */
export async function completeGathering(id: string): Promise<ApiGathering> {
  const res = await authRequest<{ data: ApiGathering }>(`/da-services/gatherings/${encodeURIComponent(id)}/complete`, { method: "POST" });
  return res.data;
}
