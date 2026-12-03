"use client";

import { useEffect, useState } from "react";
import { logFailedRequest } from "@/lib/devLog";
import type { MyProfile } from "./api";
import { getMyProfile } from "./myProfileCache";

/**
 * The signed-in user's registry profile from the shared cache: undefined while loading, null when it could not be read
 * (the cause is logged in development).
 */
export function useMyProfile(enabled = true): MyProfile | null | undefined {
  const [profile, setProfile] = useState<MyProfile | null | undefined>(undefined);
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    getMyProfile().then(
      (my) => current && setProfile(my),
      (err: unknown) => {
        logFailedRequest("GET /profile/my_profile", err);
        if (current) setProfile(null);
      },
    );
    return () => {
      current = false;
    };
  }, [enabled]);
  return profile;
}
