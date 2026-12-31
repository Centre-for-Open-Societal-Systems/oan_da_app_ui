// Org Hierarchy from the DA Hierarchy: GET /agents/my-team/tree (who reports to whom) mapped to the page's Employee tree.
import type { TeamKind, TeamTreeNode } from "@/features/agents";
import { EMPLOYEE_ROLE_LABELS, type Employee, type EmployeeRole } from "./data";

/**
 * Designation (a DA Position code on the DA Hierarchy node) → the tree's role. The patterns match the whole
 * designation, so "Woreda Administrator" or "Admin Assistant" is not an Admin; checked in this order.
 */
// A designation is a DA_POSITION code (DEVELOPMENT_AGENT) or, on older nodes, a label (Development Agent): a space
// or an underscore between the words.
const ROLE_BY_DESIGNATION: [RegExp, EmployeeRole][] = [
  [/^(programme[\s_]+)?admin(istrator)?$/i, "Admin"],
  [/^(region(al)?[\s_]+)?executive$/i, "Executive"],
  [/^woreda[\s_]*head$/i, "WoredaHead"],
  [/^(woreda[\s_]+)?supervisor$/i, "Supervisor"],
  [/^(development[\s_]+agent|da)$/i, "DA"],
];

const designationRole = (designation: string | null | undefined): EmployeeRole | null => {
  const d = designation?.trim() ?? "";
  for (const [pattern, role] of ROLE_BY_DESIGNATION) if (pattern.test(d)) return role;
  return null;
};

/** The role from the designation; a node without a known one goes by is_group (someone with reports, or a DA). */
export function roleOfNode(node: Pick<TeamTreeNode, "designation" | "is_group">): EmployeeRole {
  return designationRole(node.designation) ?? (node.is_group ? "Supervisor" : "DA");
}

/** code → area name; a code without a name shows as the code. */
export type AreaNames = Record<string, string>;

/** Where the person sits, most specific level first: "Gedo kebele", "Bako Tibe woreda", a zone or a region. */
export function placeOfNode(node: Pick<TeamTreeNode, "region" | "zone" | "woreda" | "kebele">, names: AreaNames = {}): string {
  const name = (code: string) => names[code] ?? code;
  if (node.kebele) return `${name(node.kebele)} kebele`;
  if (node.woreda) return `${name(node.woreda)} woreda`;
  if (node.zone) return `${name(node.zone)} zone`;
  return node.region ? name(node.region) : "";
}

export function employeeFromNode(node: TeamTreeNode, names: AreaNames = {}): Employee {
  const reports = (node.reports ?? []).map((r) => employeeFromNode(r, names));
  const designation = node.designation?.trim();
  return {
    id: node.name,
    name: node.full_name?.trim() || node.user || node.name,
    role: roleOfNode(node),
    // A designation the roles do not cover ("Zone Head") is shown as it is, not as the fallback role.
    ...(designation && !designationRole(designation) ? { title: designation } : {}),
    place: placeOfNode(node, names),
    user: node.user,
    daId: node.da_id,
    ...(reports.length ? { reports } : {}),
  };
}

/**
 * The top rows of the tree. The DA Hierarchy's top node ("All DA Hierarchy") has no user, so it is not a person:
 * its children are the top rows instead. Empty without a tree.
 */
export function treeFromApi(tree: TeamTreeNode | null, names: AreaNames = {}): Employee[] {
  if (!tree) return [];
  return tree.user ? [employeeFromNode(tree, names)] : (tree.reports ?? []).map((r) => employeeFromNode(r, names));
}

/** Every area code in the tree, to read their names (useAreaNames) once the tree is on screen. */
export function treeAreaCodes(tree: TeamTreeNode | null): string[] {
  if (!tree) return [];
  const codes = [tree.region, tree.zone, tree.woreda, tree.kebele].filter((c): c is string => !!c);
  return [...new Set([...codes, ...(tree.reports ?? []).flatMap(treeAreaCodes)])];
}

/** The id of the signed-in user's own node (matched on the node's user), or null. */
export function findSelfId(roots: Employee[], userIds: (string | null | undefined)[]): string | null {
  const ids = new Set(userIds.filter((u): u is string => !!u).map((u) => u.toLowerCase()));
  const walk = (e: Employee): string | null => {
    if (e.user && ids.has(e.user.toLowerCase())) return e.id;
    for (const r of e.reports ?? []) {
      const hit = walk(r);
      if (hit) return hit;
    }
    return null;
  };
  for (const root of roots) {
    const hit = walk(root);
    if (hit) return hit;
  }
  return null;
}

/** The label of the person's role: their own designation when the roles do not cover it. */
export const roleLabel = (e: Employee): string => e.title ?? EMPLOYEE_ROLE_LABELS[e.role];

/** What the tree shows, from the `team` of /agents/my-team/tree. */
export const TEAM_SUBTITLES: Partial<Record<TeamKind, string>> = {
  all: "Everyone in the DA Hierarchy, by reporting line.",
  reports: "You and everyone who reports to you.",
  peers: "Your supervisor's team: your supervisor, you and your teammates.",
  self: "Your place in the DA Hierarchy.",
};
