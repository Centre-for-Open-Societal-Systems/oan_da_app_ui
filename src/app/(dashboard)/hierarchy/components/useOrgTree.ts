import { useEffect, useState } from "react";
import { fetchMyTeamTree, type TeamKind, type TeamTreeNode } from "@/features/agents";
import { ApiError } from "@/lib/api";

export type TreeState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; team: TeamKind; tree: TeamTreeNode | null };

/** The signed-in user's part of the DA Hierarchy (GET /agents/my-team/tree), and a retry. */
export function useOrgTree(): [TreeState, () => void] {
  const [state, setState] = useState<TreeState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    fetchMyTeamTree()
      .then(({ team, tree }) => {
        if (live) setState({ status: "ready", team, tree });
      })
      .catch((err: unknown) => {
        if (live) setState({ status: "error", message: err instanceof ApiError ? err.message : "Could not load the hierarchy." });
      });
    return () => {
      live = false;
    };
  }, [attempt]);
  const retry = () => {
    setState({ status: "loading" });
    setAttempt((a) => a + 1);
  };
  return [state, retry];
}
