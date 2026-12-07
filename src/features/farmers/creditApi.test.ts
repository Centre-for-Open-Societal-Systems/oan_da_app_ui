import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";

const { authRequest } = vi.hoisted(() => ({ authRequest: vi.fn() }));
vi.mock("@/features/auth", () => ({ authRequest }));

import { describeCreditError, fetchCreditProfile, fetchLeadCreditInfo, formatEtb, listCreditApplications } from "./creditApi";

beforeEach(() => authRequest.mockReset());

const row = { application_id: "APP-2026-00349", farmer_id: "FR-459940330417", status: "Submitted", stage_label: "Submitted", loan_amount: 78000, bank: "PB-0090", loan_product_name: "Livestock Loan", first_name: "Abdi", last_name: "Tolera", lead_id: "LD-0345" };

describe("Access to Credit (A2C pass-through)", () => {
  it("lists the farmer's applications from the A2C body inside the DA envelope", async () => {
    authRequest.mockResolvedValueOnce({ data: { status: "success", data: [row], pagination: { page: 1, limit: 20, total: 1, total_pages: 1, has_next: false } } });
    await expect(listCreditApplications("FR-459940330417")).resolves.toEqual({ items: [row], pagination: { page: 1, limit: 20, total: 1, total_pages: 1, has_next: false } });
    expect(authRequest).toHaveBeenCalledWith("/da-services/farmers/FR-459940330417/credit-applications?page=1&page_size=20");
  });

  it("reads a missing list as empty", async () => {
    authRequest.mockResolvedValueOnce({ data: { status: "success", data: null } });
    await expect(listCreditApplications("FR-1", { page: 2, pageSize: 5 })).resolves.toEqual({ items: [], pagination: { page: 2, limit: 5, total: 0, total_pages: 1, has_next: undefined } });
  });

  it("opens the full profile and the lead's credit lines", async () => {
    authRequest.mockResolvedValueOnce({ data: { status: "success", data: { application_id: "APP-2026-00349", woreda: "Ada'a" } } });
    await expect(fetchCreditProfile("FR-1", "APP-2026-00349")).resolves.toEqual({ application_id: "APP-2026-00349", woreda: "Ada'a" });
    expect(authRequest).toHaveBeenLastCalledWith("/da-services/farmers/FR-1/credit-applications/APP-2026-00349/full-profile");

    const line = { name: "LCR-2026-00348", loan_amount: 78000, loan_type: "Livestock Loan" };
    authRequest.mockResolvedValueOnce({ data: { status: "success", data: [line] } });
    await expect(fetchLeadCreditInfo("FR-1", "LD-0345")).resolves.toEqual([line]);
    expect(authRequest).toHaveBeenLastCalledWith("/da-services/farmers/FR-1/leads/LD-0345/credit-info");
  });

  it("explains each failure as the guide asks", () => {
    expect(describeCreditError(new ApiError("x", 401))).toMatch(/sign in again/);
    expect(describeCreditError(new ApiError("x", 403))).toMatch(/not allowed/);
    expect(describeCreditError(new ApiError("x", 404))).toMatch(/No credit record/);
    expect(describeCreditError(new ApiError("x", 503))).toBe("Access to Credit is unavailable. Try again shortly.");
    expect(describeCreditError(new ApiError("Bad lead", 422))).toBe("Bad lead");
    expect(formatEtb(78000)).toBe("ETB 78,000");
    expect(formatEtb(null)).toBe("—");
  });
});
