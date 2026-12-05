import { authRequest, openAuthFile } from "@/features/auth";

// A farmer's visit documents: everything attached to any of the farmer's visits (evidence from Log Visit Outcome and
// the visit's Evidence panel), for the farmer profile's Documents tab. Backend PR #150 (DA-463).

/** One row of GET /farmers/{farmer_id}/attachments, newest first. */
export interface FarmerVisitDocument {
  /** Attachment id, for the view route. */
  id: string;
  /** File name, for display. */
  name: string;
  /** Crop / Livestock / Soil … as picked when it was attached. */
  kind: string;
  /** ISO time it was taken; null when the device sent none. */
  captured_at: string | null;
  gps?: { lat: number | null; lng: number | null } | null;
  sync_state?: string | null;
  visit_id: string;
  farmer_id: string;
}

const farmerPath = (farmerId: string) => `/da-services/farmers/${encodeURIComponent(farmerId)}/attachments`;

/** GET /farmers/{farmer_id}/attachments: the farmer's visit documents, newest first (500 at most). */
export async function listFarmerVisitDocuments(farmerId: string, { limit = 500, start = 0 }: { limit?: number; start?: number } = {}): Promise<FarmerVisitDocument[]> {
  const query = new URLSearchParams({ limit: String(limit), start: String(start) });
  const res = await authRequest<{ data: FarmerVisitDocument[] | null }>(`${farmerPath(farmerId)}?${query}`);
  return res.data ?? [];
}

/**
 * GET /farmers/{farmer_id}/attachments/{id}/view: opens the document inline in `tab` (a window opened during the click),
 * or saves it when there is no tab.
 */
export function openFarmerVisitDocument(farmerId: string, doc: Pick<FarmerVisitDocument, "id" | "name">, tab: Window | null): Promise<void> {
  return openAuthFile(`${farmerPath(farmerId)}/${encodeURIComponent(doc.id)}/view`, doc.name || doc.id, tab);
}
