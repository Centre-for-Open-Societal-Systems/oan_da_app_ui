import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";

const { authRequest } = vi.hoisted(() => ({ authRequest: vi.fn() }));
vi.mock("@/features/auth", () => ({ authRequest }));

import { fetchTodayPlan } from "./agentSummary";
import { clearMyProfileCache } from "@/features/profile";

const items = [{ kind: "gathering", id: "G-1", time: "10:00", title: "Training", subtitle: null, status: "Cancelled", href: "/gatherings/G-1" }];
const wantsDaId = () => new ApiError("da_id is required.", 400, undefined, "VALIDATION_ERROR");

// The DA's own profile is shared between calls; each test reads it afresh.
beforeEach(() => {
  authRequest.mockReset();
  clearMyProfileCache();
});

describe("fetchTodayPlan", () => {
  it("asks for the day only (no da_id)", async () => {
    authRequest.mockResolvedValueOnce({ data: { date: "2026-11-30", items } });
    expect(await fetchTodayPlan("2026-11-30")).toEqual(items);
    expect(authRequest).toHaveBeenCalledWith("/da-services/dashboard/today?date=2026-11-30");
  });

  // TODO(oan_da_app_services#136): drop the two fallback tests with the fallback.
  it("retries with the DA's own DA-ID when an older backend answers 400 VALIDATION_ERROR", async () => {
    authRequest
      .mockRejectedValueOnce(wantsDaId())
      .mockResolvedValueOnce({ data: { profile: { da_id: "DA-7" }, pending_requests: [] } })
      .mockResolvedValueOnce({ data: { date: "2026-11-30", items } });
    expect(await fetchTodayPlan("2026-11-30")).toEqual(items);
    expect(authRequest).toHaveBeenLastCalledWith("/da-services/dashboard/today?date=2026-11-30&da_id=DA-7");
  });

  it("shows the first error when the retry fails as well", async () => {
    authRequest
      .mockRejectedValueOnce(wantsDaId())
      .mockResolvedValueOnce({ data: { profile: { da_id: "DA-7" }, pending_requests: [] } })
      .mockRejectedValueOnce(new ApiError("Request failed (500).", 500));
    await expect(fetchTodayPlan("2026-11-30")).rejects.toThrow("da_id is required.");
  });

  it("passes other errors through without a retry", async () => {
    authRequest.mockRejectedValueOnce(new ApiError("Request failed (500).", 500));
    await expect(fetchTodayPlan("2026-11-30")).rejects.toThrow("500");
    authRequest.mockRejectedValueOnce(new ApiError("Not permitted.", 403, undefined, "PERMISSION_DENIED"));
    await expect(fetchTodayPlan("2026-11-30")).rejects.toThrow("Not permitted.");
    expect(authRequest).toHaveBeenCalledTimes(2);
  });
});
