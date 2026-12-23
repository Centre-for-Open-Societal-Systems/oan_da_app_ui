import { isLatitude, isLongitude } from "@/lib/coords";
import { todayIso } from "@/lib/utils";
import { FARMERS } from "../data";
import { looksLikePhone, phoneDigits } from "../farmersApi";
import type { Farmer } from "../types";
import type { PlanAreaScope } from "./planVisitArea";
import { planVisit, planVisitsBatch, type BatchVisitItem, type PlannedVisit } from "../visitsApi";

// "Advisory" visits capture the farmer's questions and the advice given (see AdvisoryQaFields).
export const ADVISORY_VISIT = "Advisory";
export const VISIT_TYPES = ["Crop Survey", "Livestock Survey", "Services", "Follow-up", ADVISORY_VISIT];

/** One question raised by the farmer and the advice to give, on an Advisory visit. */
export interface AdvisoryQa {
  id: number;
  question: string;
  answer: string;
}

export const DURATIONS = ["30 min", "45 min", "60 min", "90 min"];
/** The visit priority the DA picks on the form (sent as `priority`). */
export const PRIORITY_LEVELS = ["High", "Medium", "Low"] as const;
export type PriorityLevel = (typeof PRIORITY_LEVELS)[number];
export const PRIORITIES = ["High — overdue by 4 days", "Medium — due this week", "Low — routine"];
export const PRIORITY_BY_LEVEL = { high: PRIORITIES[0], medium: PRIORITIES[1], low: PRIORITIES[2] } as const;

/** Pre-filled reason for a visit, e.g. from a Priority-list flag. */
export interface VisitPreset {
  reason: string;
  visitType: string;
  level: keyof typeof PRIORITY_BY_LEVEL;
}

/**
 * Outcome shown in place of the form after Plan/Schedule (sent to the visits API).
 * `farmer` and `visitId` list every farmer / visit of a batch; `count` is the number of farmers.
 */
export type PlanVisitResult = { farmer?: string; when: string; visitId?: string; count?: number };

/** A batch visit plans one visit per farmer, for at most this many farmers at once. */
export const MAX_BATCH_FARMERS = 5;

/** Adds the farmer, or removes them when already picked; a full batch stays as it is. */
export function toggleFarmer(picked: Farmer[], farmer: Farmer, max = MAX_BATCH_FARMERS): Farmer[] {
  if (picked.some((f) => f.id === farmer.id)) return picked.filter((f) => f.id !== farmer.id);
  return picked.length >= max ? picked : [...picked, farmer];
}

/** "A", "A and B", "A, B and C". */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

export interface BatchOutcome<T> {
  planned: { farmer: Farmer; visit: T }[];
  failed: { farmer: Farmer; reason: string }[];
}

/** One farmer on the batch result: planned (visitId, when) or failed (reason). */
export interface BatchRow {
  farmer: Farmer;
  visitId?: string;
  /** Human-readable date/time the visit was planned for. */
  when?: string;
  /** The backend's error; set only when the visit was not planned. */
  reason?: string;
  /** What was sent for a failed farmer: edited on the result and sent again by Resubmit / Retry failed. */
  request?: BatchVisitItem;
}

/**
 * The batch result after a (re)try: a farmer's latest outcome replaces their earlier row, in the original order;
 * farmers new to the batch are added at the end.
 */
export function mergeBatchRows(prev: BatchRow[], planned: BatchRow[], failed: BatchRow[]): BatchRow[] {
  const latest = new Map<string, BatchRow>([...planned, ...failed].map((r) => [r.farmer.id, r]));
  const rows = prev.map((r) => latest.get(r.farmer.id) ?? r);
  const seen = new Set(prev.map((r) => r.farmer.id));
  return [...rows, ...[...latest.values()].filter((r) => !seen.has(r.farmer.id))];
}

const PLAN_FAILED = "Could not plan the visit.";
const reasonOf = (err: unknown) => (err instanceof Error && err.message ? err.message : PLAN_FAILED);

/**
 * Plans the farmers' visits on POST /visits: one farmer sends the single-visit body, 2-5 farmers one batch body
 * (`visits: [...]`, envelope `user`). Each farmer ends up planned or failed with the backend's reason.
 */
export async function planFarmers(
  farmers: Farmer[],
  /** Whose plan the visits go to: the DA's Frappe User, plus their DA-ID when an officer plans for them. */
  { user, daId }: { user: string; daId?: string },
  itemFor: (farmer: Farmer) => BatchVisitItem,
): Promise<BatchOutcome<PlannedVisit>> {
  const owner = { user, ...(daId && { da_id: daId }) };
  if (farmers.length === 1) {
    const [farmer] = farmers;
    try {
      return { planned: [{ farmer, visit: await planVisit({ ...itemFor(farmer), ...owner }) }], failed: [] };
    } catch (err) {
      return { planned: [], failed: [{ farmer, reason: reasonOf(err) }] };
    }
  }

  const items = farmers.map((farmer) => ({ farmer, body: itemFor(farmer) }));
  let result;
  try {
    result = await planVisitsBatch({ ...owner, visits: items.map((i) => i.body) });
  } catch (err) {
    // 400: none of the visits was created.
    return { planned: [], failed: farmers.map((farmer) => ({ farmer, reason: reasonOf(err) })) };
  }

  // Both lists carry the farmer_id sent (the failures echo the item received).
  const failedReason = new Map(result.failed.map((f) => [f.farmer_id, f.reason]));
  const outcome: BatchOutcome<PlannedVisit> = { planned: [], failed: [] };
  for (const { farmer, body } of items) {
    const visit = result.created.find((v) => v.farmer_id === body.farmer_id);
    if (visit) outcome.planned.push({ farmer, visit });
    else outcome.failed.push({ farmer, reason: failedReason.get(body.farmer_id) || PLAN_FAILED });
  }
  return outcome;
}

/** The farmer's phone number as the visit's `farmer_mobile`: "" when the farmer has none. */
export const farmerMobile = (farmer: Farmer) => farmer.phone?.trim() ?? "";

/** Mobile numbers typed on the form for farmers the list has none for, by farmer id. */
export type TypedMobiles = Record<string, string>;

/** A typed mobile number without its spaces and dashes. */
const cleanMobile = (value: string) => value.trim().replace(/[\s-]/g, "");

/** What is wrong with a typed mobile number, or null. It is optional: an empty one is fine. */
export function mobileProblem(value: string): string | null {
  const v = cleanMobile(value);
  if (!v) return null;
  return /^\+?\d{9,15}$/.test(v) ? null : "Enter a valid mobile number, e.g. +251911234567.";
}

/** The number the visit's SMS goes to: the farmer's own from the list, else the one typed on the form; "" with neither. */
export const visitMobile = (farmer: Farmer, typed: TypedMobiles = {}) => farmerMobile(farmer) || cleanMobile(typed[farmer.id] ?? "");

/** The farmers the visit's SMS cannot reach (no phone number); none when the SMS is not asked for. */
export const farmersWithoutMobile = (farmers: Farmer[], notifySms: boolean) => (notifySms ? farmers.filter((f) => !farmerMobile(f)) : []);

/** What a failed visit's Edit works on: the request that was sent, plus the parts of it the form shows in its own shape. */
export interface VisitEdit {
  request: BatchVisitItem;
  location: PlotLocation;
  advisoryQa: AdvisoryQa[];
}

/** Opens a sent request for editing. */
export function toVisitEdit(request: BatchVisitItem): VisitEdit {
  const qa = (request.advisory_qa ?? []).map((row, i) => ({ id: i + 1, question: row.question, answer: row.answer }));
  return {
    request,
    location: { plotRef: request.plot_ref ?? "", ...(request.plot_name && { plotName: request.plot_name }), lat: request.location ? String(request.location.lat) : "", lng: request.location ? String(request.location.lng) : "" },
    advisoryQa: qa.length > 0 ? qa : [{ id: 1, question: "", answer: "" }],
  };
}

/**
 * The request to send again from an edit, or what is wrong with it. The plot, its latitude / longitude, the priority
 * reason and the Advisory questions are written back as POST /visits takes them; questions go only with an Advisory visit.
 */
export function fromVisitEdit({ request, location, advisoryQa }: VisitEdit, now: Date = new Date()): { request?: BatchVisitItem; error?: string } {
  if (!location.plotRef) return { error: "Pick the plot to visit. A farmer with no registered plot cannot be visited." };
  const parsed = parseLocation(location);
  if (parsed.error) return { error: parsed.error };
  if (isPastTimeToday(request.date, request.time, now)) return { error: "For today, pick the current time or later." };
  if (request.notify_farmer_sms && !request.farmer_mobile) return { error: "This farmer has no phone number for the SMS." };
  const next: BatchVisitItem = { ...request, purpose: request.purpose.trim(), plot_ref: location.plotRef };
  if (location.plotName) next.plot_name = location.plotName;
  else delete next.plot_name;
  if (parsed.location) next.location = parsed.location;
  else delete next.location;
  const reason = next.priority_reason?.trim();
  if (reason) next.priority_reason = reason;
  else delete next.priority_reason;
  const questions = advisoryQa.filter((qa) => qa.question.trim()).map((qa) => ({ question: qa.question.trim(), answer: qa.answer.trim() }));
  if (next.visit_type === ADVISORY_VISIT && questions.length > 0) next.advisory_qa = questions;
  else delete next.advisory_qa;
  return { request: next };
}

/** A farmer's visit location as typed: the plot (plot_ref) and the plot's latitude / longitude. */
export interface PlotLocation {
  plotRef: string;
  /** The picked plot as the list shows it, sent as plot_name. */
  plotName?: string;
  lat: string;
  lng: string;
}
export const EMPTY_LOCATION: PlotLocation = { plotRef: "", lat: "", lng: "" };

/**
 * The typed latitude / longitude as the visit's `location`: undefined when both are empty, an error when only one is
 * given, either is not a number or is out of range (lat -90..90, lng -180..180).
 */
export function parseLocation({ lat, lng }: Pick<PlotLocation, "lat" | "lng">): { location?: { lat: number; lng: number }; error?: string } {
  const a = lat.trim();
  const b = lng.trim();
  if (!a && !b) return {};
  if (!a || !b) return { error: "Enter both latitude and longitude, or neither." };
  const la = Number(a);
  const lo = Number(b);
  if (!isLatitude(la)) return { error: "Latitude must be a number from -90 to 90." };
  if (!isLongitude(lo)) return { error: "Longitude must be a number from -180 to 180." };
  return { location: { lat: la, lng: lo } };
}

/** "45 min" → 45. */
export const durationMinutes = (label: string) => parseInt(label, 10) || 45;

/** "High — overdue by 4 days" → level "High" and reason "Overdue by 4 days". */
export function splitPriority(label: string): { level: "Low" | "Medium" | "High"; reason?: string } {
  const [head, ...rest] = label.split(" — ");
  const level = head === "High" || head === "Low" ? head : "Medium";
  const reason = rest.join(" — ").trim();
  return { level, reason: reason ? reason[0].toUpperCase() + reason.slice(1) : undefined };
}

/** Values of the form's uncontrolled detail inputs (see VisitDetailsFields). */
export function readVisitDetails() {
  const value = (id: string) => (document.getElementById(id) as HTMLInputElement | HTMLSelectElement | null)?.value ?? "";
  return { purpose: value("visit-purpose").trim(), date: value("visit-date"), time: value("visit-time"), duration: value("visit-duration"), priority: value("visit-priority") };
}

/** The current local time as "HH:MM": the Plan a Visit time by default. */
export function nowHm() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/**
 * A today's visit time this many minutes before now is still accepted. The default time is the time the form opened, and
 * a DA can take a few minutes to fill it in; without the grace the default itself would be refused on submit.
 */
export const PAST_TIME_GRACE_MIN = 15;

const minutesOf = (hm: string) => {
  const [h, m] = hm.split(":").map(Number);
  return h * 60 + m;
};

/** True when the visit is for today and its time is more than PAST_TIME_GRACE_MIN minutes before `now`. */
export function isPastTimeToday(date: string, time: string, now: Date = new Date()): boolean {
  if (date !== todayIso(now) || time === "") return false;
  const current = now.getHours() * 60 + now.getMinutes();
  return minutesOf(time) < current - PAST_TIME_GRACE_MIN;
}

export const FORM_ID = "plan-visit-form";

/**
 * Farmers whose name, phone or kebele contains the (lower-cased, trimmed) term; all of them when it is empty. A term of
 * digits is also matched against the phone number however it is written (+251…, 0…, with spaces).
 */
export function matchFarmers(term: string, choices: Farmer[]): Farmer[] {
  if (!term) return choices;
  const digits = looksLikePhone(term) ? phoneDigits(term) : "";
  return choices.filter((f) => `${f.name} ${f.phone} ${f.kebele}`.toLowerCase().includes(term) || (digits !== "" && phoneDigits(f.phone ?? "").includes(digits)));
}

const isSampleFarmer = (farmer: Farmer) => FARMERS.some((f) => f.id === farmer.id);

/**
 * The Farmer ID (`FR-…`, the API's reg_id) every farmer API call sends: the internal farmer_id only when a farmer has
 * no reg_id. A sample farmer gets a mock code derived from the record.
 */
export const registryCode = (farmer: Farmer) =>
  isSampleFarmer(farmer) ? `FR-${(88000 + farmer.name.length * 31 + farmer.kebele.length * 7).toString().slice(0, 5)}` : farmer.regId ?? farmer.id;

/** "2026-11-20", "10:00" → "20 Nov 2026 at 10:00". */
export function formatWhen(date: string | undefined, time: string | undefined) {
  if (!date) return "the chosen date";
  const label = new Date(`${date}T00:00:00`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  return time ? `${label} at ${time}` : label;
}

/** Human-readable date/time from the (uncontrolled) date and time inputs. */
export const readWhen = () =>
  formatWhen((document.getElementById("visit-date") as HTMLInputElement | null)?.value, (document.getElementById("visit-time") as HTMLInputElement | null)?.value);

/** The officer's area for the DA list: Region → Zone → Woreda → Kebele, by code ("" = not chosen). */
export interface PlanArea {
  region: string;
  zone: string;
  woreda: string;
  kebele: string;
}

export const EMPTY_PLAN_AREA: PlanArea = { region: "", zone: "", woreda: "", kebele: "" };

/** The area codes POST /visits requires. */
export interface VisitGeoCodes {
  region_code: string;
  zone_code: string;
  woreda_code: string;
  kebele_code: string;
}

/**
 * The visit's area codes: the form's area (the user's own levels and the ones they picked), with any level it leaves
 * empty taken from the DA the visit is for. Null when a level is still missing, since the backend takes all four or none.
 */
export function visitGeoCodes(area: PlanArea, agent?: { region?: string | null; zone?: string | null; woreda?: string | null; kebele?: string | null } | null): VisitGeoCodes | null {
  const code = (level: keyof PlanArea) => area[level]?.trim() || agent?.[level]?.trim() || "";
  const codes = { region_code: code("region"), zone_code: code("zone"), woreda_code: code("woreda"), kebele_code: code("kebele") };
  return Object.values(codes).every(Boolean) ? codes : null;
}

/** The levels that sit under each level: picking a level clears them, since their options change. */
const LEVELS_BELOW: Record<keyof PlanArea, (keyof PlanArea)[]> = {
  region: ["zone", "woreda", "kebele"],
  zone: ["woreda", "kebele"],
  woreda: ["kebele"],
  kebele: [],
};

/** The area with `level` set to `code`, and every level under it cleared. */
export function pickPlanArea(area: PlanArea, level: keyof PlanArea, code: string): PlanArea {
  const next = { ...area, [level]: code };
  for (const below of LEVELS_BELOW[level]) next[below] = "";
  return next;
}

/** The DA list's filters for an area: only the levels that are chosen are sent. */
export function planAreaFilters(area: PlanArea): { region?: string[]; zone?: string[]; woreda?: string[]; kebele?: string[] } {
  const filters: Record<string, string[]> = {};
  for (const level of ["region", "zone", "woreda", "kebele"] as const) if (area[level]) filters[level] = [area[level]];
  return filters;
}

const ALL_AREA_LEVELS: (keyof PlanArea)[] = ["region", "zone", "woreda", "kebele"];

/** The area with every locked level set to the user's own code (locked wins over what was picked). */
export function applyLocked(area: PlanArea, locked: PlanAreaScope["locked"]): PlanArea {
  const next = { ...area };
  for (const level of ALL_AREA_LEVELS) {
    const own = locked[level];
    if (own) next[level] = own.id;
  }
  return next;
}

/** What each farmer's visit has of its own in a batch: when, how long and what for. The visit type is common. */
export interface FarmerVisitDetails {
  /** "2026-10-16" */
  date: string;
  /** "10:30" */
  time: string;
  duration_min: number;
  purpose: string;
}

/** A farmer's details as their card starts: today, the current time, 45 minutes and no purpose yet. */
export const newFarmerVisitDetails = (): FarmerVisitDetails => ({ date: todayIso(), time: nowHm(), duration_min: 45, purpose: "" });

/** What is missing or wrong in one farmer's details, or null when the visit can be planned with them. */
export function farmerDetailsProblem(d: FarmerVisitDetails, now: Date = new Date()): string | null {
  if (!d.purpose.trim()) return "Enter the purpose of the visit.";
  if (!d.date) return "Choose a date.";
  if (d.date < todayIso(now)) return "You cannot select past date for visit.";
  if (!d.time) return "Choose a time.";
  if (isPastTimeToday(d.date, d.time, now)) return "For today, pick the current time or later.";
  return null;
}
