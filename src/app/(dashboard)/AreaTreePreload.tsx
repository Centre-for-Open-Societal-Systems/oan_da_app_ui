"use client";

import { useEffect } from "react";
import { preloadAreaTree } from "@/features/geo";
import { useAuthStore } from "@/store/useAuthStore";

// Reads the signed-in user's area tree (regions > zones > woredas > kebeles, narrowed by their /me location) once after
// sign-in and on each page load, so every screen shows area names from it (see preloadAreaTree). A refresh within the
// hour reads the lists from this tab's storage, not the server.
export function AreaTreePreload() {
  const profile = useAuthStore((s) => s.profile);
  const location = profile?.location;

  useEffect(() => {
    if (!profile) return;
    void preloadAreaTree(location);
    // The location is all the tree depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!profile, location?.region?.id, location?.zone?.id, location?.woreda?.id, location?.kebele?.id]);

  return null;
}
