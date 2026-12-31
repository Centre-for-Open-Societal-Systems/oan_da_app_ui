import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "@/store/useAuthStore";
import type { Farmer } from "@/features/farmers";
import { ApiError } from "@/lib/api";
import {
  addFarmersToSegment,
  confirmationOf,
  createBeneficiarySegment,
  criteriaOf,
  describeAddResult,
  describeSegmentError,
  fetchCriteriaDocument,
  hasEligibility,
  listBeneficiarySegments,
  listFarmerBeneficiaries,
  resolveFarmerArea,
  segmentIsActive,
  setBeneficiarySegmentActive,
  updateBeneficiarySegment,
  validateSegment,
} from "./api";

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() { return this.map.size; }
  clear() { this.map.clear(); }
  getItem(k: string) { return this.map.get(k) ?? null; }
  key(i: number) { return [...this.map.keys()][i] ?? null; }
  removeItem(k: string) { this.map.delete(k); }
  setItem(k: string, v: string) { this.map.set(k, String(v)); }
}

const CRITERIA = "Attended the training\nFollows the practice";
const PACKAGE = { name: "BS-00001", eligibility_criteria: CRITERIA };

const fetchMock = vi.fn<typeof fetch>();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

// The geo Master Data, by "<level>:<parent>".
const GEO: Record<string, { code: string; name: string }[]> = {
  "region:ET": [{ code: "ET01", name: "Tigray" }, { code: "ET04", name: "Oromia" }],
  "zone:ET04": [{ code: "ET0401", name: "North Western" }, { code: "ET0402", name: "West Shewa" }],
  "woreda:ET0401": [{ code: "ET040101", name: "Shire Endaslasie town" }],
  // Same woreda name in another zone, without the kebele: must not be picked.
  "woreda:ET0402": [{ code: "ET040201", name: "Shire Endaslasie town" }],
  "kebele:ET040101": [{ code: "ET04010101", name: "Lekatit" }],
  "kebele:ET040201": [{ code: "ET04020109", name: "Other" }],
};

/** Answers get_master_data from GEO and the beneficiary POST with `post`. */
function route(post: (body: Record<string, unknown>) => Response) {
  fetchMock.mockImplementation(async (input, init) => {
    const url = new URL(String(input), "http://x");
    if (url.pathname.endsWith("/get_master_data")) {
      const parent = url.searchParams.get("parent")!;
      return json({ data: (GEO[`${url.searchParams.get("field_name")}:${parent}`] ?? []).map((r) => ({ ...r, parent })) });
    }
    if (url.pathname.endsWith("/farmer-beneficiaries") && init?.method === "POST") return post(JSON.parse(String(init.body)));
    return json({ message: "unexpected" }, 500);
  });
}

const farmer = () => ({ id: "uuid-1", regId: "FR-101", name: "Aster", kebele: "Lekatit", woreda: "Shire Endaslasie town", region: "Oromia" }) as Farmer;

beforeEach(() => {
  globalThis.sessionStorage = new MemoryStorage();
  globalThis.localStorage = new MemoryStorage();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  useAuthStore.getState().signIn({ id: "u", name: "u", email: "u" }, "Supervisor", { accessToken: "t", refreshToken: "r", expiresAt: Date.now() + 600_000 });
});

describe("reads", () => {
  it("asks for segment counts", async () => {
    fetchMock.mockResolvedValueOnce(json({ data: [{ name: "BS-00001", title: "Package 1", short_desc: null, long_desc: null, farmer_beneficiary_count: 3 }] }));
    await expect(listBeneficiarySegments()).resolves.toHaveLength(1);
    expect(String(fetchMock.mock.calls[0][0])).toBe("/v1/da-services/beneficiary-segments?limit=500&get_count=true");
  });

  it("returns the rows and the total", async () => {
    fetchMock.mockResolvedValueOnce(json({ data: [{ name: "FB-1", farmer_id: "uuid-1" }], meta: { total: 7 } }));
    await expect(listFarmerBeneficiaries({ beneficiary_segment: "BS-00001" })).resolves.toMatchObject({ total: 7, items: [{ name: "FB-1" }] });
    expect(String(fetchMock.mock.calls[0][0])).toBe("/v1/da-services/farmer-beneficiaries?limit=50&start=0&beneficiary_segment=BS-00001");
  });

  it("asks for one page with limit and start", async () => {
    fetchMock.mockResolvedValueOnce(json({ data: [], meta: { total: 120 } }));
    await expect(listFarmerBeneficiaries({ kebele: "ET04010101", limit: 25, start: 50 })).resolves.toMatchObject({ total: 120 });
    expect(String(fetchMock.mock.calls[0][0])).toBe("/v1/da-services/farmer-beneficiaries?limit=25&start=50&kebele=ET04010101");
  });
});

describe("resolveFarmerArea", () => {
  it("finds the region, the woreda among its zones and the kebele under that woreda by name", async () => {
    route(() => json({}));
    await expect(resolveFarmerArea(farmer())).resolves.toEqual({ region: "ET04", zone: "ET0401", woreda: "ET040101", kebele: "ET04010101" });
  });

  it("explains a kebele that is not in the Master Data", async () => {
    route(() => json({}));
    await expect(resolveFarmerArea({ kebele: "Nowhere", woreda: "Shire Endaslasie town", region: "Oromia" })).resolves.toEqual({ error: expect.stringContaining("Nowhere") });
  });
});

describe("addFarmersToSegment", () => {
  it("posts the farmers of one area together, each with their name and confirmed criteria, and sorts out added / already in / failed", async () => {
    const posted: Record<string, unknown>[] = [];
    route((body) => {
      posted.push(body);
      return json({ data: { created: [{ name: "FB-9", farmer_id: "FR-101" }], skipped: ["FR-102"] } }, 201);
    });

    const r = await addFarmersToSegment(
      [
        farmer(),
        { ...farmer(), id: "uuid-2", regId: "FR-102", name: "Bekele" },
        { ...farmer(), id: "uuid-3", regId: "FR-103", name: "Chala", kebele: "Nowhere" },
        { ...farmer(), id: "uuid-4", regId: undefined, name: "Dawit" },
        // No name in the registry (the list shows the id instead): the backend refuses a blank name, so it is not sent.
        { ...farmer(), id: "uuid-5", regId: "FR-105", name: "FR-105" },
      ],
      PACKAGE,
    );

    expect(r.failed.map((f) => f.farmer.name)).toEqual(["Chala", "Dawit", "FR-105"]);
    expect(r.failed[2].reason).toContain("no name");
    expect(posted).toEqual([
      { farmers: [{ farmer_id: "FR-101", farmer_name: "Aster", confirmed_criteria: CRITERIA }, { farmer_id: "FR-102", farmer_name: "Bekele", confirmed_criteria: CRITERIA }], beneficiary_segment: "BS-00001", region: "ET04", zone: "ET0401", woreda: "ET040101", kebele: "ET04010101" },
    ]);
    expect(r.added.map((a) => a.name)).toEqual(["FB-9"]);
    expect(r.skipped.map((f) => f.name)).toEqual(["Bekele"]);

    expect(describeAddResult(r, "Package 1")).toMatchObject({ tone: "warning", text: expect.stringContaining("1 farmer added to “Package 1”") });
  });

  it("sends every farmer with the area picked in the form, without looking it up", async () => {
    const posted: Record<string, unknown>[] = [];
    route((body) => {
      posted.push(body);
      return json({ data: { created: [{ name: "FB-9", farmer_id: "FR-101" }], skipped: [] } }, 201);
    });
    const area = { region: "ET01", zone: "ET0101", woreda: "ET010108", kebele: "ET01010805" };
    await addFarmersToSegment([farmer(), { ...farmer(), id: "uuid-3", regId: "FR-103", name: "Chala", kebele: "Nowhere" }], PACKAGE, area);
    expect(posted).toEqual([{ farmers: [{ farmer_id: "FR-101", farmer_name: "Aster", confirmed_criteria: CRITERIA }, { farmer_id: "FR-103", farmer_name: "Chala", confirmed_criteria: CRITERIA }], beneficiary_segment: "BS-00001", ...area }]);
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("get_master_data"))).toBe(false);
  });

  it("keeps the backend's reason when a POST is refused", async () => {
    route(() => json({ message: "Not permitted for this kebele." }, 403));
    const r = await addFarmersToSegment([farmer()], PACKAGE);
    expect(r.failed[0].reason).toContain("Not permitted");
    expect(describeAddResult(r, "Package 1").tone).toBe("error");
  });
});

describe("packages (admin)", () => {
  it("asks for the inactive packages too on the admin list", async () => {
    fetchMock.mockResolvedValueOnce(json({ data: [{ name: "BS-00002", title: "Off", short_desc: null, long_desc: null, is_active: 0 }] }));
    const rows = await listBeneficiarySegments({ includeInactive: true });
    expect(String(fetchMock.mock.calls[0][0])).toBe("/v1/da-services/beneficiary-segments?limit=500&get_count=true&include_inactive=true");
    expect(segmentIsActive(rows[0])).toBe(false);
  });

  it("treats a row without is_active as active (the active-only list)", () => {
    expect(segmentIsActive({})).toBe(true);
    expect(segmentIsActive({ is_active: 1 })).toBe(true);
    expect(segmentIsActive({ is_active: false })).toBe(false);
  });

  it("creates a package with trimmed text and leaves empty descriptions out", async () => {
    fetchMock.mockResolvedValueOnce(json({ data: { name: "BS-00003", title: "Teff package", short_desc: null, long_desc: null, is_active: 1 } }, 201));
    await expect(createBeneficiarySegment({ title: "  Teff package ", eligibility_criteria: ` ${CRITERIA}\n`, is_active: true, short_desc: "  ", long_desc: "" })).resolves.toMatchObject({ name: "BS-00003" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("/v1/da-services/beneficiary-segments");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({ title: "Teff package", eligibility_criteria: CRITERIA, is_active: true });
  });

  it("sends both descriptions when they are filled", async () => {
    fetchMock.mockResolvedValueOnce(json({ data: { name: "BS-00004", title: "T", short_desc: "s", long_desc: "l" } }, 201));
    await createBeneficiarySegment({ title: "T", eligibility_criteria: CRITERIA, is_active: false, short_desc: " s ", long_desc: " l " });
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({ title: "T", eligibility_criteria: CRITERIA, is_active: false, short_desc: "s", long_desc: "l" });
  });

  it("switches a package off by its id", async () => {
    fetchMock.mockResolvedValueOnce(json({ data: { name: "BS-00001", title: "P", short_desc: null, long_desc: null, is_active: 0 } }));
    await setBeneficiarySegmentActive("BS-00001", false);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("/v1/da-services/beneficiary-segments/BS-00001");
    expect(init?.method).toBe("PATCH");
    expect(JSON.parse(String(init?.body))).toEqual({ is_active: false });
  });

  it("updates the title and descriptions, sending an emptied description as empty text", async () => {
    fetchMock.mockResolvedValueOnce(json({ data: { name: "BS-00001", title: "New title", short_desc: null, long_desc: "long" } }));
    await expect(updateBeneficiarySegment("BS-00001", { title: " New title ", eligibility_criteria: CRITERIA, short_desc: "  ", long_desc: " long " })).resolves.toMatchObject({ title: "New title" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("/v1/da-services/beneficiary-segments/BS-00001");
    expect(init?.method).toBe("PATCH");
    expect(JSON.parse(String(init?.body))).toEqual({ title: "New title", eligibility_criteria: CRITERIA, short_desc: "", long_desc: "long" });
  });

  it("sends a criteria document as multipart in place of written criteria, asks to remove one, and reads its link by the package id", async () => {
    const file = new File(["%PDF-"], "guideline.pdf", { type: "application/pdf" });
    fetchMock.mockResolvedValueOnce(json({ data: { name: "BS-00005", title: "T", criteria_document_name: "guideline.pdf" } }, 201));
    await expect(createBeneficiarySegment({ title: " T ", eligibility_criteria: CRITERIA, is_active: true, document: file })).resolves.toMatchObject({ criteria_document_name: "guideline.pdf" });
    const form = fetchMock.mock.calls[0][1]?.body as FormData;
    expect(Object.fromEntries([...form.entries()].filter(([key]) => key !== "file"))).toEqual({ title: "T", is_active: "true" });
    expect((form.get("file") as File).name).toBe("guideline.pdf");

    fetchMock.mockResolvedValueOnce(json({ data: { name: "BS-00005", title: "T", criteria_document_name: null } }));
    await updateBeneficiarySegment("BS-00005", { title: "T", eligibility_criteria: CRITERIA, removeDocument: true });
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toMatchObject({ remove_document: true });

    fetchMock.mockResolvedValueOnce(json({ data: { document_id: "BS-00005", url: "https://files/guideline" } }));
    await expect(fetchCriteriaDocument("BS-00005")).resolves.toBe("https://files/guideline");
    expect(String(fetchMock.mock.calls[2][0])).toBe("/v1/da-services/documents/BS-00005?registry=da-services");
  });

  it("takes written criteria or a document as a package's criteria, and confirms a farmer against whichever it has", () => {
    expect(validateSegment({ title: "T", short_desc: "", eligibility_criteria: "", document: false })).toEqual({ document: "Add the criteria document." });
    expect(validateSegment({ title: "T", short_desc: "", eligibility_criteria: "", document: true })).toEqual({});
    const written = { eligibility_criteria: CRITERIA, criteria_document_name: null };
    const byDocument = { eligibility_criteria: null, criteria_document_name: "guideline.pdf" };
    expect([written, byDocument, { eligibility_criteria: " ", criteria_document_name: null }].map(hasEligibility)).toEqual([true, true, false]);
    expect([confirmationOf(written), confirmationOf(byDocument)]).toEqual([CRITERIA, "Document: guideline.pdf"]);
  });

  it("checks the title, the 140-character limits and that there is a criterion", () => {
    expect(validateSegment({ title: "  ", short_desc: "", eligibility_criteria: CRITERIA })).toEqual({ title: "Title is required." });
    expect(validateSegment({ title: "x".repeat(141), short_desc: "y".repeat(141), eligibility_criteria: CRITERIA })).toEqual({ title: "Title can be at most 140 characters.", short_desc: "Short description can be at most 140 characters." });
    expect(validateSegment({ title: "Teff package", short_desc: "ok", eligibility_criteria: CRITERIA })).toEqual({});
    expect(validateSegment({ title: "Teff package", short_desc: "", eligibility_criteria: " \n " })).toEqual({ eligibility_criteria: "Add at least one criterion." });
  });

  it("reads one criterion per line, without blank lines", () => {
    expect(criteriaOf(" Attended the training \n\nFollows the practice\n")).toEqual(["Attended the training", "Follows the practice"]);
    expect(criteriaOf(null)).toEqual([]);
  });

  it("says so when the backend has no package route yet, and keeps the backend's reason otherwise", () => {
    expect(describeSegmentError(new ApiError("Not found", 404), "x")).toMatch(/cannot save packages yet/);
    expect(describeSegmentError(new ApiError("Method not allowed", 405), "x")).toMatch(/cannot save packages yet/);
    expect(describeSegmentError(new ApiError("nope", 403), "x")).toBe("Only an administrator can create or change packages.");
    expect(describeSegmentError(new ApiError("Title must be unique", 400), "x")).toBe("Title must be unique");
    expect(describeSegmentError("boom", "Could not create the package.")).toBe("Could not create the package.");
  });
});
