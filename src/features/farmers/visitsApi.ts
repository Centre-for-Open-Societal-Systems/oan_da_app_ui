import { authRequest } from "@/features/auth";
import { ApiError } from "@/lib/api";
import { toSchedule } from "@/lib/schedule";

/**
 * A visit to plan, as the form holds it. A DA plans for themself; an officer must also send `da_id`. POST /visits takes
 * `date` and `time` as scheduled_date and scheduled_time (see toWire).
 */
export interface PlanVisitRequest {
  farmer_id: string;
  /** The farmer's display name as the UI shows it; required, stored as sent (no registry lookup on the backend). */
  farmer_name: string;
  /** Frappe User name (email) of the DA the visit is for; the backend reads da_id from it. Required, no session fallback. */
  user: string;
  /** "2026-10-16" */
  date: string;
  /** "10:30" */
  time: string;
  /** Crop Survey, Livestock Survey, Services, Advisory or Follow-up. */
  visit_type: string;
  purpose: string;
  duration_min: number;
  /** Optional on the backend (null when left out); the form always has one. */
  priority: "Low" | "Medium" | "High";
  priority_reason?: string;
  /**
   * The farmer's plot the visit is for (a plot id from the farmer's land details). Optional in the form: left out when
   * no plot is picked. With one, a second open visit for the same farmer and plot with an overlapping specialization is
   * refused (409).
   */
  plot_ref?: string;
  /** The plot as the form shows it, stored as sent. */
  plot_name?: string;
  /** The visit's area: one Region / Zone / Woreda / Kebele chain inside the caller's own area. All four are required. */
  region_code: string;
  zone_code: string;
  woreda_code: string;
  kebele_code: string;
  location?: { lat: number; lng: number };
  notify_farmer_sms: boolean;
  /** The farmer's phone number as the farmers list shows it; the backend requires it when `notify_farmer_sms` is true. */
  farmer_mobile?: string;
  /** Advisory visits only: the farmer's questions and the advice to give. */
  advisory_qa?: { question: string; answer: string }[];
  da_id?: string;
  /** Same id on a retry returns the visit already created instead of a duplicate. */
  client_op_id: string;
}

/** The planned visit as the backend stores it (subset the portal uses). */
export interface PlannedVisit {
  /** Visit id, e.g. "DA-VIS-0001". */
  name: string;
  da_id: string;
  farmer_id: string;
  farmer_name?: string | null;
  visit_type: string;
  physical_status: string;
  /** "2026-10-16" */
  scheduled_date?: string | null;
  /** "10:30:00" */
  scheduled_time?: string | null;
  duration_min: number;
  priority?: string | null;
}

/** A visit as POST /visits takes it: the form's date and time under the backend's names. */
const toWire = <T extends { date: string; time: string }>({ date, time, ...rest }: T) => ({ ...rest, ...toSchedule(date, time) });

/**
 * POST /v1/da-services/visits (201). A second open visit for the same farmer and plot with an overlapping
 * specialization is refused with 409; its message names the visit already planned.
 */
export async function planVisit(body: PlanVisitRequest): Promise<PlannedVisit> {
  const res = await authRequest<{ data: PlannedVisit }>("/da-services/visits", { method: "POST", body: toWire(body) });
  return res.data;
}

/** One item of a batch plan: a single-visit body without `user` / `da_id` (the envelope's apply). */
export type BatchVisitItem = Omit<PlanVisitRequest, "user" | "da_id">;

/** Batch body of the same POST /visits: 1-5 visits, each for a different farmer. */
export interface PlanVisitsBatchRequest {
  user: string;
  da_id?: string;
  visits: BatchVisitItem[];
}

export interface PlanVisitsBatchResult {
  created: PlannedVisit[];
  failed: { farmer_id: string; reason: string }[];
}

/** A failed batch item: the backend's error plus the item it received (`request`). */
type RawBatchFailure = { error?: string; code?: string; request?: { farmer_id?: string } };
type RawBatch = { created?: PlannedVisit[]; failed?: RawBatchFailure[] };

const toBatchResult = (data: RawBatch): PlanVisitsBatchResult => ({
  created: data.created ?? [],
  failed: (data.failed ?? []).map((f) => ({ farmer_id: (f.request?.farmer_id ?? "").trim(), reason: f.error || "Could not plan the visit." })),
});

/**
 * POST /v1/da-services/visits with `visits: [...]`: 201 when at least one visit was created (the others come back
 * in `failed`), 400 with the same body when none was. Both come back as a result; other errors are thrown.
 */
export async function planVisitsBatch(body: PlanVisitsBatchRequest): Promise<PlanVisitsBatchResult> {
  try {
    const res = await authRequest<{ data: RawBatch }>("/da-services/visits", { method: "POST", body: { ...body, visits: body.visits.map(toWire) } });
    return toBatchResult(res.data);
  } catch (err) {
    const data = err instanceof ApiError && err.status === 400 ? (err.body as { data?: RawBatch } | null)?.data : undefined;
    if (data && Array.isArray(data.failed)) return toBatchResult(data);
    throw err;
  }
}
