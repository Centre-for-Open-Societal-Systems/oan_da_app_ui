import { useAuthStore } from "@/store/useAuthStore";
import { fetchMyProfile, type MyProfile } from "./api";

/** How long a read of GET /profile/my_profile is reused by the screens that only need the user's own ids and contact. */
export const MY_PROFILE_TTL_MS = 5 * 60 * 1000;

let cached: { user: string; at: number; request: Promise<MyProfile> } | null = null;

/**
 * GET /profile/my_profile, shared: screens that only read the user's DA-ID, boss or mobile reuse one request for a few
 * minutes. The cache belongs to the signed-in user and is dropped on a failure, so the next call asks again.
 * My profile itself reads fresh with fetchMyProfile().
 */
export function getMyProfile(now = Date.now()): Promise<MyProfile> {
  const user = useAuthStore.getState().user?.id ?? "";
  if (cached && cached.user === user && now - cached.at < MY_PROFILE_TTL_MS) return cached.request;
  const request = fetchMyProfile();
  const entry = { user, at: now, request };
  cached = entry;
  request.catch(() => {
    if (cached === entry) cached = null;
  });
  return request;
}

/** Forget the shared profile, e.g. after the user's own change request was applied. */
export function clearMyProfileCache() {
  cached = null;
}
