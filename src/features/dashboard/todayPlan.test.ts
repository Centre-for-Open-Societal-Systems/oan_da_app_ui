import { beforeEach, describe, expect, it, vi } from "vitest";

const { authRequest } = vi.hoisted(() => ({ authRequest: vi.fn() }));
vi.mock("@/features/auth", () => ({ authRequest }));

import { fetchTodayPlan } from "./agentSummary";

const items = [{ kind: "gathering", id: "G-1", time: "10:00", title: "Training", subtitle: null, status: "Cancelled", href: "/gatherings/G-1" }];

beforeEach(() => authRequest.mockReset());

describe("fetchTodayPlan", () => {
  it("asks for the day only (no da_id)", async () => {
    authRequest.mockResolvedValueOnce({ data: { date: "2026-11-30", items } });
    expect(await fetchTodayPlan("2026-11-30")).toEqual(items);
    expect(authRequest).toHaveBeenCalledWith("/da-services/dashboard/today?date=2026-11-30");
  });

  it("retries with the DA's own DA-ID when an older backend wants da_id", async () => {
    authRequest
      .mockRejectedValueOnce(new Error("da_id is required"))
      .mockResolvedValueOnce({ data: { profile: { da_id: "DA-7" }, pending_requests: [] } })
      .mockResolvedValueOnce({ data: { date: "2026-11-30", items } });
    expect(await fetchTodayPlan("2026-11-30")).toEqual(items);
    expect(authRequest).toHaveBeenLastCalledWith("/da-services/dashboard/today?date=2026-11-30&da_id=DA-7");
  });

  it("passes other errors through", async () => {
    authRequest.mockRejectedValueOnce(new Error("Request failed (500)."));
    await expect(fetchTodayPlan("2026-11-30")).rejects.toThrow("500");
    expect(authRequest).toHaveBeenCalledTimes(1);
  });
});
