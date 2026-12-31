import { authRequest } from "@/features/auth";
import { ApiError } from "@/lib/api";

// Access to Credit (A2C) for a farmer, through the DA Services pass-through (backend PR #164, docs/a2c-frontend.md).
// Each answer is the A2C body unchanged: `response.data` is A2C's own {status, message, data, pagination}. The farmer is
// the shared Farmer-ID ("FR-…") A2C stores. A2C reads only; there is no create / documents / notes call yet.

/** One loan application of GET /farmers/{farmer_id}/credit-applications (A2C fields as sent). */
export interface CreditApplication {
  application_id: string;
  farmer_id?: string | null;
  /** A2C's own status and stage label; shown as sent, never mapped to fixed stage names. */
  status?: string | null;
  stage_label?: string | null;
  loan_amount?: number | null;
  /** A2C's bank / partner id, e.g. "PB-0090". */
  bank?: string | null;
  loan_product_name?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  /** For GET …/leads/{lead_id}/credit-info. */
  lead_id?: string | null;
  [field: string]: unknown;
}

export interface CreditPagination {
  page: number;
  limit: number;
  total: number;
  total_pages: number;
  has_next?: boolean;
}

/** One credit line of GET /farmers/{farmer_id}/leads/{lead_id}/credit-info. */
export interface LeadCreditLine {
  name: string;
  loan_amount?: number | null;
  loan_type?: string | null;
  purpose_message?: string | null;
  created_by?: string | null;
  creation?: string | null;
  [field: string]: unknown;
}

/** A2C's body inside the DA envelope. */
type A2CBody<T> = { status?: string; message?: string; data?: T | null; pagination?: Partial<CreditPagination> | null };

const farmerPath = (farmerId: string) => `/da-services/farmers/${encodeURIComponent(farmerId)}`;

/** GET /farmers/{farmer_id}/credit-applications: the farmer's loan applications, one page. */
export async function listCreditApplications(farmerId: string, { page = 1, pageSize = 20 }: { page?: number; pageSize?: number } = {}): Promise<{ items: CreditApplication[]; pagination: CreditPagination }> {
  const query = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
  const body = (await authRequest<{ data: A2CBody<CreditApplication[]> | null }>(`${farmerPath(farmerId)}/credit-applications?${query}`)).data ?? {};
  const items = Array.isArray(body.data) ? body.data.filter((r) => r && r.application_id) : [];
  const p = body.pagination ?? {};
  const limit = p.limit ?? pageSize;
  const total = p.total ?? items.length;
  return { items, pagination: { page: p.page ?? page, limit, total, total_pages: p.total_pages ?? Math.max(1, Math.ceil(total / Math.max(1, limit))), has_next: p.has_next } };
}

/** GET …/credit-applications/{application_id}/full-profile: the application's full A2C profile, as sent. */
export async function fetchCreditProfile(farmerId: string, applicationId: string): Promise<Record<string, unknown>> {
  const body = (await authRequest<{ data: A2CBody<Record<string, unknown>> | null }>(`${farmerPath(farmerId)}/credit-applications/${encodeURIComponent(applicationId)}/full-profile`)).data ?? {};
  return body.data && typeof body.data === "object" ? body.data : {};
}

/** GET /farmers/{farmer_id}/leads/{lead_id}/credit-info: the lead's credit lines. */
export async function fetchLeadCreditInfo(farmerId: string, leadId: string): Promise<LeadCreditLine[]> {
  const body = (await authRequest<{ data: A2CBody<LeadCreditLine[]> | null }>(`${farmerPath(farmerId)}/leads/${encodeURIComponent(leadId)}/credit-info`)).data ?? {};
  return Array.isArray(body.data) ? body.data : [];
}

/** What the Credit tab says for a failed call (docs/a2c-frontend.md, "Errors FE should handle"). */
export function describeCreditError(err: unknown): string {
  if (!(err instanceof ApiError)) return err instanceof Error ? err.message : "Could not load the credit applications.";
  if (err.status === 401) return "Your session has ended. Please sign in again.";
  if (err.status === 403) return "You are not allowed to see this farmer's credit applications.";
  if (err.status === 404) return "No credit record was found.";
  if (err.status === 0 || err.status >= 500) return "Access to Credit is unavailable. Try again shortly.";
  return err.message || "Access to Credit did not accept the request.";
}

/** "ETB 78,000" for an amount; "—" for none. */
export const formatEtb = (amount: number | null | undefined) =>
  typeof amount === "number" && Number.isFinite(amount) ? `ETB ${amount.toLocaleString("en-US", { maximumFractionDigits: 2 })}` : "—";
