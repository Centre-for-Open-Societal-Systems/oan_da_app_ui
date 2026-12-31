import { authRequest } from "@/features/auth";
import { queryString } from "@/lib/query";
import { listKbGeo } from "@/features/communication";
import type { Farmer } from "@/features/farmers";
import { ApiError } from "@/lib/api";

// DA Services "4. Beneficiary": Beneficiary Segments (the packages) and Farmer Beneficiaries (which farmer is in which
// package). Frappe's DocType permissions and the caller's area decide what is read and who may add.

/** One Beneficiary Segment from GET /beneficiary-segments (active ones only, unless inactive ones are asked for). */
export interface ApiSegment {
  name: string;
  title: string;
  short_desc: string | null;
  long_desc: string | null;
  /** One criterion per line (criteriaOf). Empty when the criteria are a document, and on a package saved before the field existed. */
  eligibility_criteria?: string | null;
  /** File name of the document that holds the criteria in place of written ones (fetchCriteriaDocument opens it). */
  criteria_document_name?: string | null;
  /** Frappe check field (1 / 0). Not sent by the active-only list, where every row is active. */
  is_active?: number | boolean | null;
  /** With get_count: Farmer Beneficiaries in it that the caller may read; null when they may not read any. */
  farmer_beneficiary_count?: number | null;
}

/** One Farmer Beneficiary row: area values are area codes (e.g. "ET04-W01-K01"). */
export interface ApiFarmerBeneficiary {
  name: string;
  /** The Frappe user who added it. */
  user: string;
  farmer_id: string;
  /** The farmer's name as it was sent when the row was added (backend PR #206); empty on a row saved before the field existed. */
  farmer_name?: string | null;
  region: string;
  zone: string;
  woreda: string;
  kebele: string;
  beneficiary_segment: string;
  /** The package's criteria as `user` confirmed them; empty on a row saved before the field existed. */
  confirmed_criteria?: string | null;
  creation: string;
  modified: string;
}

/** POST body: every farmer gets its own Farmer Beneficiary, all with the same area and segment. */
export interface FarmerBeneficiaryRequest {
  /**
   * 1-500 farmers, each with the Farmer ID as people see it ("FR-…", the farmer's reg_id) and the farmer's name (both
   * required, backend PR #206). The former `farmer_ids` is refused with 400.
   */
  farmers: { farmer_id: string; farmer_name: string; confirmed_criteria: string }[];
  region: string;
  zone: string;
  woreda: string;
  kebele: string;
  beneficiary_segment: string;
}

/**
 * GET /beneficiary-segments: the packages, newest first, with their member counts. Active ones only, unless
 * `includeInactive` asks for the switched-off ones too (the admin's package list).
 */
export async function listBeneficiarySegments({ includeInactive, ...p }: { search?: string; limit?: number; start?: number; includeInactive?: boolean } = {}): Promise<ApiSegment[]> {
  const res = await authRequest<{ data: ApiSegment[] }>(`/da-services/beneficiary-segments${queryString({ limit: 500, ...p, get_count: true, include_inactive: includeInactive ? true : undefined })}`);
  return res.data ?? [];
}

/** The criteria in an `eligibility_criteria` / `confirmed_criteria` text, one per line. */
export const criteriaOf = (text: string | null | undefined): string[] => (text ?? "").split("\n").map((line) => line.trim()).filter(Boolean);

/** Whether a package has its criteria, written or as a document. Without them it takes no farmers. */
export const hasEligibility = (s: Pick<ApiSegment, "eligibility_criteria" | "criteria_document_name"> | null | undefined): boolean =>
  criteriaOf(s?.eligibility_criteria).length > 0 || Boolean(s?.criteria_document_name);

/**
 * What is sent as a farmer's `confirmed_criteria` once the user has confirmed: the package's written criteria, or
 * "Document: <file name>" for a package whose criteria are a document. The backend refuses anything else.
 */
export const confirmationOf = (s: Pick<ApiSegment, "eligibility_criteria" | "criteria_document_name">): string =>
  criteriaOf(s.eligibility_criteria).length > 0 ? (s.eligibility_criteria ?? "") : s.criteria_document_name ? `Document: ${s.criteria_document_name}` : "";

/** Shown where farmers cannot be added to a package because it has no criteria; the backend refuses them too. */
export const NO_CRITERIA_TEXT = "This package has no eligibility criteria yet. An administrator must add them before farmers can be added.";

/** A package is active unless the backend says otherwise: the active-only list sends no `is_active`. */
export const segmentIsActive = (s: Pick<ApiSegment, "is_active">) => s.is_active === undefined || s.is_active === null || Boolean(Number(s.is_active));

/** Frappe "Data" fields hold at most 140 characters (Title, Short Description). */
export const SEGMENT_TEXT_MAX = 140;

/** POST body for a new package: the fields of the Beneficiary Segment DocType. Its id ("BS-00001") is set by the backend. */
export interface SegmentRequest {
  title: string;
  /** Left out when the criteria are a document. */
  eligibility_criteria?: string;
  is_active: boolean;
  short_desc?: string;
  long_desc?: string;
}

/**
 * What is wrong with a package form, by field; empty when it can be sent. The criteria are written, or a document:
 * `document` says whether the form has one (a picked file, or the package's current one) and is left out for a form
 * with written criteria.
 */
export function validateSegment(values: { title: string; short_desc: string; eligibility_criteria: string; document?: boolean }): Partial<Record<"title" | "short_desc" | "eligibility_criteria" | "document", string>> {
  const errors: ReturnType<typeof validateSegment> = {};
  const title = values.title.trim();
  if (!title) errors.title = "Title is required.";
  else if (title.length > SEGMENT_TEXT_MAX) errors.title = `Title can be at most ${SEGMENT_TEXT_MAX} characters.`;
  if (values.short_desc.trim().length > SEGMENT_TEXT_MAX) errors.short_desc = `Short description can be at most ${SEGMENT_TEXT_MAX} characters.`;
  if (values.document === undefined) {
    if (criteriaOf(values.eligibility_criteria).length === 0) errors.eligibility_criteria = "Add at least one criterion.";
  } else if (!values.document) errors.document = "Add the criteria document.";
  return errors;
}

/** The criteria document takes one PDF, JPG or PNG (the types FileDropInput accepts). */
export const CRITERIA_DOCUMENT_HINT = "One PDF, JPG or PNG up to 5 MB. Farmers are added after the user has opened it and confirmed.";

/** The fields as JSON; with a criteria document, as multipart form fields with the document as `file`. */
function segmentBody<T extends Record<string, string | boolean>>(fields: T, document?: File | null): T | FormData {
  if (!document) return fields;
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, String(value));
  form.append("file", document);
  return form;
}

/**
 * POST /beneficiary-segments: creates a package (Admin only). Its criteria are the written ones, or the picked
 * `document` (then no written criteria are sent). Empty descriptions are left out.
 */
export async function createBeneficiarySegment(values: { title: string; eligibility_criteria: string; is_active: boolean; short_desc?: string; long_desc?: string; document?: File | null }): Promise<ApiSegment> {
  const short = values.short_desc?.trim();
  const long = values.long_desc?.trim();
  const criteria = values.document ? "" : values.eligibility_criteria.trim();
  const fields: SegmentRequest = { title: values.title.trim(), ...(criteria ? { eligibility_criteria: criteria } : {}), is_active: values.is_active, ...(short ? { short_desc: short } : {}), ...(long ? { long_desc: long } : {}) };
  const res = await authRequest<{ data: ApiSegment }>("/da-services/beneficiary-segments", { method: "POST", body: segmentBody({ ...fields }, values.document) });
  return res.data;
}

/**
 * PATCH /beneficiary-segments/{id}: changes a package's title, descriptions and criteria (Admin only). An emptied description
 * is sent as "", so it is cleared on the backend too. The on / off state is not touched. A picked `document` replaces
 * the criteria document, `removeDocument` takes it off, and with neither it stays as it is. A package has written
 * criteria or a document: send the criteria as "" with a document, and `removeDocument` with written criteria.
 */
export async function updateBeneficiarySegment(
  id: string,
  values: { title: string; eligibility_criteria: string; short_desc?: string; long_desc?: string; document?: File | null; removeDocument?: boolean },
): Promise<ApiSegment | undefined> {
  const fields = { title: values.title.trim(), eligibility_criteria: values.eligibility_criteria.trim(), short_desc: values.short_desc?.trim() ?? "", long_desc: values.long_desc?.trim() ?? "" };
  const body = segmentBody(values.removeDocument && !values.document ? { ...fields, remove_document: true } : fields, values.document);
  const res = await authRequest<{ data?: ApiSegment }>(`/da-services/beneficiary-segments/${encodeURIComponent(id)}`, { method: "PATCH", body });
  return res.data;
}

/**
 * GET /documents/{segment id}?registry=da-services: a short-lived link to a package's criteria document. Whoever may
 * read the package may open it.
 */
export async function fetchCriteriaDocument(segmentId: string): Promise<string> {
  return (await authRequest<{ data: { url: string } }>(`/da-services/documents/${encodeURIComponent(segmentId)}?registry=da-services`)).data.url;
}

/** PATCH /beneficiary-segments/{id}: switches a package on or off (Admin only). */
export async function setBeneficiarySegmentActive(id: string, active: boolean): Promise<ApiSegment | undefined> {
  const res = await authRequest<{ data?: ApiSegment }>(`/da-services/beneficiary-segments/${encodeURIComponent(id)}`, { method: "PATCH", body: { is_active: active } });
  return res.data;
}

/** The text to show when creating or switching a package fails. */
export function describeSegmentError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    // A backend without the create / update routes answers a bare 404, or 405 on the list route. A 404 with the
    // NOT_FOUND code is the route itself saying the package does not exist, so its own message is shown.
    if ((err.status === 404 && err.code !== "NOT_FOUND") || err.status === 405) return "The server cannot save packages yet. The package API is not available on this backend.";
    if (err.status === 403) return "Only an administrator can create or change packages.";
  }
  return err instanceof Error && err.message ? err.message : fallback;
}

/** Rows per page of GET /farmer-beneficiaries when the caller does not say. */
export const FARMER_BENEFICIARIES_PAGE_SIZE = 50;

/**
 * GET /farmer-beneficiaries: one page of the links the caller may read, newest first. Paged with `limit` and `start`
 * (the offset); `total` counts every link that matches the exact-match filters.
 */
export async function listFarmerBeneficiaries(
  p: { farmer_id?: string; beneficiary_segment?: string; kebele?: string; limit?: number; start?: number } = {},
): Promise<{ items: ApiFarmerBeneficiary[]; total: number }> {
  const res = await authRequest<{ data: ApiFarmerBeneficiary[]; meta: { total: number } }>(`/da-services/farmer-beneficiaries${queryString({ limit: FARMER_BENEFICIARIES_PAGE_SIZE, start: 0, ...p })}`);
  return { items: res.data, total: res.meta?.total ?? res.data.length };
}

/**
 * POST /farmer-beneficiaries: adds farmers of one area to one package in a single call. Farmers already in it come back
 * in `skipped`; any other failure creates nothing.
 */
export async function createFarmerBeneficiaries(body: FarmerBeneficiaryRequest): Promise<{ created: ApiFarmerBeneficiary[]; skipped: string[] }> {
  const res = await authRequest<{ data: { created: ApiFarmerBeneficiary[]; skipped: string[] } }>("/da-services/farmer-beneficiaries", { method: "POST", body });
  return { created: res.data.created ?? [], skipped: res.data.skipped ?? [] };
}

/** The backend takes at most this many farmers per POST. */
const MAX_BULK = 500;

// ----- Farmer area → area codes ---------------------------------------------------------------------------------
// The farmer list gives area names ("Oromia", "Shire Endaslasie town", "Lekatit"); the POST needs their geo Master Data
// codes (GET /get_master_data?data_type=geo, the codes DA Region / Zone / Woreda / Kebele are keyed by). The region is
// found by name, the woreda by name among the woredas of the region's zones, and the kebele by name under that woreda.
// Every list is read once per page (listKbGeo caches it).

const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

export type FarmerArea = Pick<FarmerBeneficiaryRequest, "region" | "zone" | "woreda" | "kebele">;

/** The farmer's area codes, or a reason they could not be found in the geo Master Data. */
export async function resolveFarmerArea(farmer: Pick<Farmer, "kebele" | "woreda" | "region">): Promise<FarmerArea | { error: string }> {
  const kebeleName = norm(farmer.kebele);
  const woredaName = norm(farmer.woreda);
  const regionName = norm(farmer.region);
  if (!kebeleName || kebeleName === "—" || !woredaName || !regionName) return { error: "The farmer's region, woreda or kebele is missing in the Farmer Registry." };

  const region = (await listKbGeo("region", "ET")).find((r) => norm(r.name) === regionName);
  if (!region) return { error: `Region “${farmer.region}” was not found in the Master Data.` };
  const zones = await listKbGeo("zone", region.code);
  const woredas = (await Promise.all(zones.map((z) => listKbGeo("woreda", z.code)))).flat().filter((w) => norm(w.name) === woredaName);
  if (woredas.length === 0) return { error: `Woreda “${farmer.woreda}” was not found in ${farmer.region} in the Master Data.` };
  // The same woreda name can sit in two zones: the one holding the kebele is taken.
  for (const woreda of woredas) {
    const kebele = (await listKbGeo("kebele", woreda.code)).find((k) => norm(k.name) === kebeleName);
    if (kebele) return { region: region.code, zone: woreda.parent, woreda: woreda.code, kebele: kebele.code };
  }
  return { error: `Kebele “${farmer.kebele}” (${farmer.woreda}) was not found in the Master Data.` };
}

// ----- Add many farmers to one package ---------------------------------------------------------------------------

export interface AddResult {
  added: ApiFarmerBeneficiary[];
  /** Already in this package (409). */
  skipped: Farmer[];
  failed: { farmer: Farmer; reason: string }[];
}

/** The name sent with a farmer: the registry's, trimmed; "" when the record has none (shown as "—" or the id). */
const sentName = (farmer: Pick<Farmer, "name" | "id" | "regId">) => {
  const name = (farmer.name ?? "").trim();
  return !name || name === "—" || name === farmer.id || name === farmer.regId ? "" : name;
};

const reasonOf = (err: unknown) => (err instanceof Error && err.message ? err.message : "Could not add the farmer.");

/**
 * The POST shares one area across its farmers, so farmers are grouped by their area codes and each group is sent in
 * one call (500 at most), one group after another, each farmer with their name. Each farmer's outcome is kept. With
 * `area` (the Kebele picked in the Add form, whose farmers were listed) every farmer is sent with it; without it each
 * farmer's area is looked up. A farmer without a Farmer ID or a name is not sent: the backend asks for both. Call it with
 * farmers whose eligibility was confirmed (EligibilityChecklist): each is sent with the criteria the package showed.
 */
export async function addFarmersToSegment(farmers: Farmer[], segment: Pick<ApiSegment, "name" | "eligibility_criteria" | "criteria_document_name">, area?: FarmerArea): Promise<AddResult> {
  const result: AddResult = { added: [], skipped: [], failed: [] };
  const groups = new Map<string, { area: FarmerArea; farmers: Farmer[] }>();
  for (const farmer of farmers) {
    if (!farmer.regId) {
      result.failed.push({ farmer, reason: "The farmer has no Farmer ID (FR-…) in the Farmer Registry." });
      continue;
    }
    if (!sentName(farmer)) {
      result.failed.push({ farmer, reason: "The farmer has no name in the Farmer Registry." });
      continue;
    }
    try {
      const found = area ?? (await resolveFarmerArea(farmer));
      if ("error" in found) {
        result.failed.push({ farmer, reason: found.error });
        continue;
      }
      const key = [found.region, found.zone, found.woreda, found.kebele].join("|");
      const group = groups.get(key) ?? { area: found, farmers: [] };
      group.farmers.push(farmer);
      groups.set(key, group);
    } catch (err) {
      result.failed.push({ farmer, reason: reasonOf(err) });
    }
  }

  for (const { area, farmers: inArea } of groups.values()) {
    for (let i = 0; i < inArea.length; i += MAX_BULK) {
      const batch = inArea.slice(i, i + MAX_BULK);
      try {
        const res = await createFarmerBeneficiaries({ farmers: batch.map((f) => ({ farmer_id: f.regId!, farmer_name: sentName(f), confirmed_criteria: confirmationOf(segment) })), beneficiary_segment: segment.name, ...area });
        const skipped = new Set(res.skipped);
        result.added.push(...res.created);
        result.skipped.push(...batch.filter((f) => skipped.has(f.regId!)));
      } catch (err) {
        // Nothing of this batch was created.
        const reason = err instanceof ApiError && err.status === 409 ? "Already in this package." : reasonOf(err);
        result.failed.push(...batch.map((farmer) => ({ farmer, reason })));
      }
    }
  }
  return result;
}

/** One line for a banner: who was added, who was already in, who failed and why. */
export function describeAddResult(r: AddResult, segmentTitle: string): { tone: "success" | "warning" | "error"; text: string } {
  const parts: string[] = [];
  if (r.added.length) parts.push(`${r.added.length} farmer${r.added.length === 1 ? "" : "s"} added to “${segmentTitle}”.`);
  if (r.skipped.length) parts.push(`Already in this package: ${r.skipped.map((f) => f.name).join(", ")}.`);
  if (r.failed.length) parts.push(`Not added: ${r.failed.map((f) => `${f.farmer.name} (${f.reason})`).join("; ")}.`);
  const tone = r.failed.length === 0 ? "success" : r.added.length ? "warning" : "error";
  return { tone, text: parts.join(" ") };
}
