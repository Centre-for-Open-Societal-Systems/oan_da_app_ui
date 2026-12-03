import { authRequest } from "@/features/auth";
import type { Role } from "@/lib/rbac";

export interface RbacAssignmentRecord {
  /** Assignment id, e.g. "DA-RBAC-00111". */
  name: string;
  user: string;
  role: string;
  da_id: string | null;
  region_scope: string | null;
  zone_scope?: string | null;
  woreda_scope: string | null;
  effective_from: string;
  effective_to: string | null;
  active: boolean;
  assigned_by: string;
}

export interface RbacQuery {
  user?: string;
  /** Backend role name, e.g. "Development Agent". */
  role?: string;
  active?: boolean;
  limit?: number;
  start?: number;
}

/** GET /rbac-assignments: the Users & Roles table (Admin). The list may arrive as a bare array or wrapped in an object. */
export async function listRbacAssignments(q: RbacQuery = {}): Promise<{ items: RbacAssignmentRecord[]; total: number }> {
  const query = new URLSearchParams();
  if (q.user) query.set("user", q.user);
  if (q.role) query.set("role", q.role);
  if (q.active !== undefined) query.set("is_active", q.active ? "1" : "0");
  query.set("limit", String(q.limit ?? 200));
  query.set("start", String(q.start ?? 0));
  const res = await authRequest<{ data: RbacAssignmentRecord[] | { assignments?: RbacAssignmentRecord[]; items?: RbacAssignmentRecord[]; total?: number }; meta?: { total?: number } }>(`/da-services/rbac-assignments?${query}`);
  const items = Array.isArray(res.data) ? res.data : (res.data.assignments ?? res.data.items ?? []);
  const total = res.meta?.total ?? (Array.isArray(res.data) ? undefined : res.data.total) ?? items.length;
  return { items, total };
}

const assignmentPath = (id: string, part = "") => `/da-services/rbac-assignments/${encodeURIComponent(id)}${part}`;

/** GET /rbac-assignments/{id}: one assignment with its scope and dates. */
export async function fetchRbacAssignment(id: string): Promise<RbacAssignmentRecord> {
  return (await authRequest<{ data: RbacAssignmentRecord }>(assignmentPath(id))).data;
}

/** Backend role names of the portal's roles (an Administrator / System Manager reads as Admin). */
const PORTAL_ROLE: Record<string, Role> = {
  "Development Agent": "DA",
  Supervisor: "Supervisor",
  Executive: "Executive",
  "Communications Officer": "CommsOfficer",
};

/** Backend role name → portal role; null for a role the portal does not know. */
export function toPortalRoleFromBackend(role: string): Role | null {
  return PORTAL_ROLE[role] ?? (/^(administrator|admin|system manager)$/i.test(role) ? "Admin" : null);
}
