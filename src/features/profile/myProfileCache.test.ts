import { beforeEach, describe, expect, it, vi } from "vitest";

const state = { user: { id: "da1@iam.internal" } as { id: string } | null };
vi.mock("@/store/useAuthStore", () => ({ useAuthStore: { getState: () => state } }));
vi.mock("./api", () => ({ fetchMyProfile: vi.fn() }));

import { fetchMyProfile, type MyProfile } from "./api";
import { MY_PROFILE_TTL_MS, clearMyProfileCache, getMyProfile } from "./myProfileCache";

const profile = (daId: string) => ({ profile: { da_id: daId }, pending_requests: [] }) as unknown as MyProfile;
const fetchMock = vi.mocked(fetchMyProfile);

beforeEach(() => {
  clearMyProfileCache();
  fetchMock.mockReset();
  state.user = { id: "da1@iam.internal" };
});

describe("getMyProfile", () => {
  it("shares one request between callers within the TTL", async () => {
    fetchMock.mockResolvedValue(profile("DA-1"));
    const [a, b] = await Promise.all([getMyProfile(1_000), getMyProfile(2_000)]);
    expect(a).toBe(b);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("asks again once the TTL has passed, or after the cache is cleared", async () => {
    fetchMock.mockResolvedValue(profile("DA-1"));
    await getMyProfile(0);
    await getMyProfile(MY_PROFILE_TTL_MS + 1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    clearMyProfileCache();
    await getMyProfile(MY_PROFILE_TTL_MS + 2);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("never hands one user's profile to another", async () => {
    fetchMock.mockResolvedValueOnce(profile("DA-1")).mockResolvedValueOnce(profile("DA-2"));
    expect((await getMyProfile(0)).profile.da_id).toBe("DA-1");
    state.user = { id: "da2@iam.internal" };
    expect((await getMyProfile(1)).profile.da_id).toBe("DA-2");
  });

  it("drops a failed request so the next call asks again", async () => {
    fetchMock.mockRejectedValueOnce(new Error("502")).mockResolvedValueOnce(profile("DA-1"));
    await expect(getMyProfile(0)).rejects.toThrow("502");
    await expect(getMyProfile(1)).resolves.toMatchObject({ profile: { da_id: "DA-1" } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
