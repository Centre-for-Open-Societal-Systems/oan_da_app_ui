import { authRequest } from "@/features/auth";
import { getMasterData } from "@/features/masterData";
import { queryString } from "@/lib/query";
import type { AgentAssignment, AgentAssignStatus, AssignmentStatus, AssociationMode, Geofence } from "./data";

/** One row of GET /v1/da-services/assignments (and the core of /assignments/me). */
export interface ApiAssignmentRow {
  da_id: string;
  agent: string;
  region: string | null;
  /** Woreda code, e.g. "ET04-W01". */
  woreda: string | null;
  /** Kebele code, e.g. "ET04-W01-K01"; null when the DA has none. */
  kebele: string | null;
  kebele_name: string | null;
  farmers: number | null;
  status: AgentAssignStatus;
  assignment_status: AssignmentStatus;
  assignment_id: string | null;
  /** ISO date. */
  effective_date: string | null;
  geofence: Geofence;
  geofence_reason: string | null;
  mode: AssociationMode | null;
  assigned_by: string | null;
  /** A pending out-of-bounds decision waiting for a supervisor. */
  flagged: { assignment_id: string; kebele: string; kebele_name: string | null; effective_date: string | null; reason: string | null } | null;
}

export interface AssignmentSummary {
  agents: number;
  unassigned: number;
  on_leave: number;
  flagged: number;
}

/** A level of the Master Data geography that the Broadcast form walks down. */
export type GeoField = "region" | "zone" | "woreda";

/** One row of GET /get_master_data for data_type=geo. */
export interface GeoArea {
  id: string;
  code: string;
  name: string;
  field_name: GeoField;
  parent: string;
  sort_order: number;
}

export interface KebeleCoverage {
  kebele: string;
  kebele_name: string;
  woreda: string;
  agents: number;
  agent_ids: string[];
  farmers: number;
  /** Farmer Registry link pending; null until then. */
  households: number | null;
  coverage: "Full" | "Agent on leave" | "Flagged" | "Uncovered";
}

export interface CoverageResponse {
  woreda: string;
  kebeles: KebeleCoverage[];
  summary: { kebeles: number; full: number; uncovered: number; flagged: number; agent_on_leave: number };
}

/** One stored assignment decision (history rows, and the answer to an assign). */
export interface AssignmentRecord {
  name: string;
  da_id: string;
  kebele: string;
  /** Proposed / Validated / Flagged / Effective / Superseded. */
  state: AssignmentStatus;
  mode: AssociationMode;
  effective_date: string | null;
  reason: string | null;
  assigned_by: string | null;
  woreda: string | null;
  geofence_result: Geofence;
  geofence_reason: string | null;
}

export interface MyAssignment extends ApiAssignmentRow {
  history: AssignmentRecord[];
}

/**
 * GET /assignments: DAs of a Woreda with their Kebele posting. A Supervisor's own Woreda is used when `woreda`
 * is left out; an Admin without one gets every DA.
 */
export async function listAssignments(p: { woreda?: string; q?: string; limit?: number; start?: number } = {}): Promise<{ rows: ApiAssignmentRow[]; total: number; summary: AssignmentSummary }> {
  const res = await authRequest<{ data: ApiAssignmentRow[]; meta: { total: number; summary: AssignmentSummary } }>(`/da-services/assignments${queryString({ limit: 500, ...p })}`);
  return { rows: res.data, total: res.meta.total, summary: res.meta.summary };
}

/** GET /assignments/coverage: one tile per Kebele of the Woreda (a Supervisor's own when left out). */
export async function fetchCoverage(woreda?: string): Promise<CoverageResponse> {
  const res = await authRequest<{ data: CoverageResponse }>(`/da-services/assignments/coverage${queryString({ woreda })}`);
  return res.data;
}

/** GET /assignments/me: the signed-in DA's current Kebele and their assignment history. */
export async function fetchMyAssignment(): Promise<MyAssignment> {
  const res = await authRequest<{ data: MyAssignment }>("/da-services/assignments/me");
  return res.data;
}

/**
 * GET /get_master_data: the areas of one geo level under a parent's code. Geo calls ignore search and current_page
 * (page 2 repeats page 1), so one call gets the whole list.
 */
export async function listGeo({ fieldName, parent }: { fieldName: GeoField; parent: string }): Promise<GeoArea[]> {
  return [...(await getMasterData<GeoArea>({ data_type: "geo", field_name: fieldName, parent }))];
}

export interface AssignRequest {
  da_id: string;
  /** Kebele code. */
  kebele: string;
  /** ISO date. */
  effective_date: string;
  reason: string;
  mode: AssociationMode;
  /** The DA's position for the geofence check; without it the result is "Not checked". */
  da_location?: { lat: number; lng: number };
  /** Same id on a retry returns the decision already made instead of a second one. */
  client_op_id: string;
}

/**
 * POST /assignments: assign or reassign a DA to a Kebele. In-boundary or unchecked → Effective (the prior
 * posting is Superseded); out-of-bounds → Flagged, not in force until a supervisor resolves it.
 */
export async function assignAgent(body: AssignRequest): Promise<AssignmentRecord> {
  const res = await authRequest<{ data: AssignmentRecord }>("/da-services/assignments", { method: "POST", body });
  return res.data;
}

export interface FarmerAssignmentRequest {
  region: string;
  zone: string;
  woreda: string;
  /** Kebele code; the agent must be posted there (an Effective Kebele assignment). */
  kebele: string;
  da_id: string;
  /** Farmer Registry internal_record_id. */
  farmer_id: string;
  farmer_name?: string;
}

/** One row of POST / GET /farmer-assignments. */
export interface FarmerAssignmentRecord extends FarmerAssignmentRequest {
  id: string;
  agent: string;
  agent_name: string | null;
  assigned_by: string;
  assigned_at: string;
}

/**
 * POST /farmer-assignments: assign one farmer to an agent posted to the farmer's Kebele. Unlike POST /farmer-links it
 * works whatever the agent's association mode; 409 when the farmer is already assigned to that agent.
 */
export async function assignFarmer(body: FarmerAssignmentRequest): Promise<FarmerAssignmentRecord> {
  const res = await authRequest<{ data: FarmerAssignmentRecord }>("/da-services/farmer-assignments", { method: "POST", body });
  return res.data;
}

/** "2026-10-20" → "20 Oct 2026"; "—" for none. */
export const formatAssignmentDate = (iso: string | null) =>
  iso ? new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "—";

/**
 * An API row in the table's shape. Kebele and Woreda show by name (`woredaNames` from the geo Master Data), and keep
 * their codes for the assign form.
 */
export function toAgentAssignment(r: ApiAssignmentRow, woredaNames: Record<string, string> = {}): AgentAssignment {
  return {
    daId: r.da_id,
    agent: r.agent,
    woreda: (r.woreda && woredaNames[r.woreda]) || r.woreda || "—",
    woredaCode: r.woreda ?? undefined,
    kebele: r.kebele ? (r.kebele_name ?? r.kebele) : null,
    kebeleCode: r.kebele ?? undefined,
    farmers: r.farmers ?? 0,
    status: r.status,
    assignmentStatus: r.assignment_status,
    effectiveDate: formatAssignmentDate(r.effective_date),
    geofence: r.geofence,
    geofenceReason: r.flagged?.reason ?? r.geofence_reason ?? undefined,
    mode: r.mode,
    assignedBy: r.assigned_by ?? undefined,
  };
}

/** Id for one device operation (client_op_id). randomUUID needs https or localhost; plain http falls back to time + random. */
export const newClientOpId = () => (typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);

// ---- Scope labels (Users & Roles) -----------------------------------------------------------------------------

/** "Oromia (ET04)" for a known code; the value itself otherwise (older rows hold names); "—" for none. */
export function areaLabel(names: Record<string, string>, code: string | null | undefined): string {
  if (!code) return "—";
  const name = names[code];
  return name ? `${name} (${code})` : code;
}

