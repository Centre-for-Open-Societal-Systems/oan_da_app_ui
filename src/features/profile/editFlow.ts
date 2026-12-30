import type { Role } from "@/lib/rbac";
import { useAuthStore } from "@/store/useAuthStore";

/**
 * Roles whose own profile edits have no approval step: their list is "My Edits" and the profile says nothing about
 * waiting for approval. Every other role (DA, Supervisor) sends each edit as a change request that waits for approval.
 * The edit itself is still sent as POST /profile/change-requests; whether it applies at once is the backend's rule.
 */
export const NO_APPROVAL_ROLES: readonly Role[] = ["CommsOfficer", "SuperAdmin", "Admin", "Executive"];

/** True when `role`'s own profile edits wait for approval. */
export const editsNeedApproval = (role: Role) => !NO_APPROVAL_ROLES.includes(role);

/** Whether the signed-in user's own profile edits wait for approval. */
export function useEditsNeedApproval(): boolean {
  return editsNeedApproval(useAuthStore((s) => s.role));
}
