import { beforeEach, describe, expect, it, vi } from "vitest";

const { authRequest, openAuthFile } = vi.hoisted(() => ({ authRequest: vi.fn(), openAuthFile: vi.fn() }));
vi.mock("@/features/auth", () => ({ authRequest, openAuthFile }));

import { isGrievanceDocumentReady, listFarmerGrievanceDocuments, openFarmerGrievanceDocument } from "./grievanceDocumentsApi";

beforeEach(() => {
  authRequest.mockReset();
  openAuthFile.mockReset();
});

describe("farmer grievance documents", () => {
  it("lists the farmer's grievance documents with the page they were read on", async () => {
    const row = { attachment: "GAT-1", ticket_number: "GRV-1", file_name: "receipt.pdf", document_type: "Receipt", scan_status: "Clean", uploaded_on: "2026-11-15 09:59:00" };
    authRequest.mockResolvedValueOnce({ data: { items: [row], pagination: { page: 1, page_size: 100, total_count: 1 } } });

    await expect(listFarmerGrievanceDocuments("FR-1")).resolves.toEqual({ items: [row], total: 1, page: 1, pageSize: 100 });
    expect(authRequest).toHaveBeenCalledWith("/da-services/farmers/FR-1/documents?page=1&page_size=100");
  });

  it("reads an empty answer as no documents", async () => {
    authRequest.mockResolvedValueOnce({ data: null });

    await expect(listFarmerGrievanceDocuments("FR-1")).resolves.toMatchObject({ items: [], total: 0 });
  });

  it("opens one with the page of its list", async () => {
    const tab = {} as Window;
    await openFarmerGrievanceDocument("FR-1", { attachment: "GAT-1", file_name: "receipt.pdf" }, { page: 1, pageSize: 100 }, tab);

    expect(openAuthFile).toHaveBeenCalledWith("/da-services/farmers/FR-1/documents/GAT-1/view?page=1&page_size=100", "receipt.pdf", tab);
  });

  it("is ready only once the virus scan is Clean", () => {
    expect(isGrievanceDocumentReady({ scan_status: "Clean" })).toBe(true);
    expect(isGrievanceDocumentReady({ scan_status: "Pending" })).toBe(false);
    expect(isGrievanceDocumentReady({ scan_status: null })).toBe(false);
  });
});
