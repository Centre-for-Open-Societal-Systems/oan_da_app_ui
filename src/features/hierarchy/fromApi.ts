// Org Hierarchy from the DA Hierarchy: GET /agents/my-team/tree (who reports to whom) mapped to the page's Employee tree.
import { fetchMyTeamTree, type TeamTreeNode } from "@/features/agents";
import { areaName, loadAreaNames } from "@/features/geo";
import type { Employee, EmployeeRole } from "./data";

/** Designation (free text on the DA Hierarchy node) → the tree's role; a node without one goes by is_group. */
const ROLE_BY_DESIGNATION: [RegExp, EmployeeRole][] = [
  [/admin/i, "Admin"],
  [/executive/i, "Executive"],
  [/woreda\s*head/i, "WoredaHead"],
  [/supervisor/i, "Supervisor"],
  [/development\s*agent|^\s*da\s*$/i, "DA"],
];

export function roleOfNode(node: Pick<TeamTreeNode, "designation" | "is_group">): EmployeeRole {
  const designation = node.designation ?? "";
  for (const [pattern, role] of ROLE_BY_DESIGNATION) if (pattern.test(designation)) return role;
  return node.is_group ? "Supervisor" : "DA";
}

/** Where the person sits, most specific level first: "Gedo kebele", "Bako Tibe woreda", a zone or a region. */
export function placeOfNode(node: Pick<TeamTreeNode, "region" | "zone" | "woreda" | "kebele">): string {
  if (node.kebele) return `${areaName(node.kebele)} kebele`;
  if (node.woreda) return `${areaName(node.woreda)} woreda`;
  if (node.zone) return `${areaName(node.zone)} zone`;
  return node.region ? areaName(node.region) : "";
}

export function employeeFromNode(node: TeamTreeNode): Employee {
  const reports = (node.reports ?? []).map(employeeFromNode);
  return {
    id: node.name,
    name: node.full_name?.trim() || node.user || node.name,
    role: roleOfNode(node),
    place: placeOfNode(node),
    user: node.user,
    daId: node.da_id,
    ...(reports.length ? { reports } : {}),
  };
}

/** The tree to show: the DA Hierarchy's unnamed top node ("All DA Hierarchy", no user) is skipped when it has one child. */
export function treeFromApi(tree: TeamTreeNode | null): Employee | null {
  if (!tree) return null;
  const top = !tree.user && tree.reports?.length === 1 ? tree.reports[0]! : tree;
  return employeeFromNode(top);
}

function areaCodes(node: TeamTreeNode): (string | null)[] {
  return [node.region, node.zone, node.woreda, node.kebele, ...(node.reports ?? []).flatMap(areaCodes)];
}

/** GET /agents/my-team/tree with area names loaded; null when the caller has no DA Hierarchy node. */
export async function loadOrgTree(): Promise<Employee | null> {
  const { tree } = await fetchMyTeamTree();
  if (tree) await loadAreaNames(areaCodes(tree));
  return treeFromApi(tree);
}

/** The id of the signed-in user's own node (matched on the node's user), or null. */
export function findSelfId(root: Employee | null, userIds: (string | null | undefined)[]): string | null {
  const ids = new Set(userIds.filter(Boolean).map((u) => u!.toLowerCase()));
  const walk = (e: Employee): string | null => (e.user && ids.has(e.user.toLowerCase()) ? e.id : (e.reports ?? []).map(walk).find(Boolean) ?? null);
  return root ? walk(root) : null;
}
