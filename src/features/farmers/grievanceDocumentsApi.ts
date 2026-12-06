import { authRequest, openAuthFile } from "@/features/auth";

// A farmer's grievance documents: every file on any grievance filed with this farmer_id (the FR id), for the farmer
// profile's Documents tab. The Grievance Service's rows are passed through as they arrive.

/** One row of GET /farmers/{farmer_id}/documents, newest first. */
export interface FarmerGrievanceDocument {
  /** Attachment id, for the view route. */
  attachment: string;
  ticket_number: string | null;
  file_name: string | null;
  mime_type?: string | null;
  size_bytes?: number | null;
  /** Receipt, Photo … as picked when it was uploaded. */
  document_type?: string | null;
  /** The file can be opened only once this is "Clean". */
  scan_status?: string | null;
  uploaded_on?: string | null;
}

/** The page a list was read with: the view route checks the document is on that same page. */
export interface GrievanceDocumentsPage {
  items: FarmerGrievanceDocument[];
  total: number;
  page: number;
  pageSize: number;
}

/** Enough for one farmer's grievance files on a single page, so View can always name the page it came from. */
export const GRIEVANCE_DOCUMENTS_PAGE_SIZE = 100;

const farmerPath = (farmerId: string) => `/da-services/farmers/${encodeURIComponent(farmerId)}/documents`;

/** GET /farmers/{farmer_id}/documents?page&page_size: the farmer's grievance documents, newest first. */
export async function listFarmerGrievanceDocuments(farmerId: string, { page = 1, pageSize = GRIEVANCE_DOCUMENTS_PAGE_SIZE }: { page?: number; pageSize?: number } = {}): Promise<GrievanceDocumentsPage> {
  const query = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
  const res = await authRequest<{ data: { items?: FarmerGrievanceDocument[] | null; pagination?: { total_count?: number | null } | null } | null }>(`${farmerPath(farmerId)}?${query}`);
  const items = res.data?.items ?? [];
  return { items, total: res.data?.pagination?.total_count ?? items.length, page, pageSize };
}

/** True when the Grievance Service will hand the file out (its virus scan is Clean). */
export const isGrievanceDocumentReady = (doc: Pick<FarmerGrievanceDocument, "scan_status">) => (doc.scan_status ?? "").toLowerCase() === "clean";

/**
 * GET /farmers/{farmer_id}/documents/{attachment}/view?page&page_size: opens the document inline in `tab` (a window
 * opened during the click). `page` / `pageSize` are those of the list the document came from.
 */
export function openFarmerGrievanceDocument(farmerId: string, doc: Pick<FarmerGrievanceDocument, "attachment" | "file_name">, { page, pageSize }: Pick<GrievanceDocumentsPage, "page" | "pageSize">, tab: Window | null): Promise<void> {
  const query = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
  return openAuthFile(`${farmerPath(farmerId)}/${encodeURIComponent(doc.attachment)}/view?${query}`, doc.file_name || doc.attachment, tab);
}
