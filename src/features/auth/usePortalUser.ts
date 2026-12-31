"use client";

import { useEffect, useState } from "react";
import { useAuthStore } from "@/store/useAuthStore";
import { refreshProfile } from "./me";

/**
 * The signed-in user's portal User (GET /me `user.id`), for the calls that must name it.
 *
 * The stored `user.id` is the portal User only when the session was built from /me. A sign-in that could not reach
 * /me keeps the Keycloak subject (or the login response's id) there, and a local mock account its email: sent as
 * `user_id`, those are refused or name someone else. A session from /me is the one that carries the hierarchy
 * `location`, so without it /me is read once more here; `userId` stays null when that fails too.
 */
export function usePortalUser(): { userId: string | null; resolving: boolean } {
  const user = useAuthStore((s) => s.user);
  const fromMe = useAuthStore((s) => !!s.profile?.location);
  const [tried, setTried] = useState(false);

  useEffect(() => {
    if (fromMe || tried) return;
    let current = true;
    // Best effort (no tokens, offline): the session is left as it is and `userId` stays null.
    void refreshProfile().finally(() => current && setTried(true));
    return () => {
      current = false;
    };
  }, [fromMe, tried]);

  return { userId: fromMe ? (user?.id ?? null) : null, resolving: !fromMe && !tried };
}
