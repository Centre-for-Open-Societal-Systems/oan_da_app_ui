"use client";

import { useEffect, useState } from "react";
import { fetchMyTeamTree, listWholeTeam, type ApiAgent, type TeamTreeNode } from "@/features/agents";
import { useAuthStore, type AuthUser } from "@/store/useAuthStore";

// GET /rbac-assignments names each user (and who assigned the role) by their portal User id only. Their names come from
// the registry the Admin can read: GET /agents/my-team (every DA Registry record, staff included, with its user / email /
// DA-ID) and the DA Hierarchy tree (GET /agents/my-team/tree, each node's user and full name). The signed-in user is
// named too: "Assigned by" is the Frappe User who made the assignment, most often this Admin.

const key = (v: string | null | undefined) => (v ?? "").trim().toLowerCase();

/** Name by every id a user can be given as: portal User, email, the part before "@", DA-ID. */
export function userNamesFrom(agents: Pick<ApiAgent, "da_id" | "user" | "email" | "full_name">[], tree: TeamTreeNode | null, me?: AuthUser | null): Map<string, string> {
  const names = new Map<string, string>();
  const add = (id: string | null | undefined, name: string | null | undefined) => {
    const k = key(id);
    const n = name?.trim();
    if (k && n && !names.has(k)) names.set(k, n);
  };
  if (me) {
    for (const id of [me.id, me.email]) add(id, me.name);
    if (me.email?.includes("@")) add(me.email.split("@")[0], me.name);
  }
  for (const a of agents) {
    for (const id of [a.user, a.email, a.da_id]) add(id, a.full_name);
    for (const id of [a.user, a.email]) if (id?.includes("@")) add(id.split("@")[0], a.full_name);
  }
  const walk = (node: TeamTreeNode | null) => {
    if (!node) return;
    add(node.user, node.full_name);
    add(node.name, node.full_name);
    add(node.da_id, node.full_name);
    if (node.user?.includes("@")) add(node.user.split("@")[0], node.full_name);
    node.reports.forEach(walk);
  };
  walk(tree);
  return names;
}

/** The name for a user id once the registry is read; null while loading or when the id is not found. */
export function useUserNames(): (id: string | null | undefined) => string | null {
  const me = useAuthStore((s) => s.user);
  const [names, setNames] = useState<Map<string, string> | null>(null);
  useEffect(() => {
    let live = true;
    Promise.all([listWholeTeam().catch(() => []), fetchMyTeamTree().then((t) => t.tree).catch(() => null)]).then(
      ([agents, tree]) => live && setNames(userNamesFrom(agents, tree, me)),
    );
    return () => {
      live = false;
    };
  }, [me]);
  return (id) => (names && id ? (names.get(key(id)) ?? null) : null);
}
