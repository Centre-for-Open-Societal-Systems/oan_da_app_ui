import type { Role } from "@/lib/rbac";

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
