import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { authRequest, downloadAuthFile, fetchAuthFile, openAuthFile } from "@/features/auth";
import { ApiError } from "@/lib/api";

// Evidence: documents attached to a grievance after it is filed. DA Services passes them on to the Grievance Service,
// which checks each file's type from its content and virus-scans it. A new file is "Pending" until that scan finishes
// and can be opened only once it is "Clean". Contract: oan_da_app_services/docs/grievance-da-http.md (Evidence).

/** The Grievance Service's limits. Only that service enforces them; the form checks them first to save an upload. */
export const MAX_EVIDENCE_FILES = 10;
export const MAX_EVIDENCE_BYTES = 10 * 1024 * 1024;
/** MAX_EVIDENCE_BYTES as people read it, "10 MB". */
export const MAX_EVIDENCE_SIZE_LABEL = `${MAX_EVIDENCE_BYTES / (1024 * 1024)} MB`;
/** JPG, PNG, PDF and MP3: the only types the Grievance Service accepts. */
export const EVIDENCE_EXTENSIONS = ["pdf", "png", "jpg", "jpeg", "mp3"];
export const EVIDENCE_TYPES_LABEL = "PDF, PNG, JPG, MP3 Audio";

/** One document on a grievance, as POST and GET /grievances/{ticket_id}/attachments return it. */
export interface GrievanceAttachment {
  attachment_id: string;
  file_name: string;
  mime_type: string | null;
  size_bytes: number | null;
  document_type: string | null;
  /** "Pending", "Clean" or "Infected"; the service serves a file only once it is "Clean". */
  scan_status: string | null;
  scanned_at: string | null;
  uploaded_at: string | null;
}

/** Whether the document passed its virus scan and can be opened. */
export const isEvidenceViewable = (attachment: GrievanceAttachment) => attachment.scan_status === "Clean";

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);
const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() && !Number.isNaN(Number(v)) ? Number(v) : null);

/**
 * One attachment row as the Grievance Service sends it (DA Services passes it through: the id is `attachment` or
 * `name`, e.g. "GR-ATT-000452", and the time `uploaded_on` / `creation`), or the older DA shape.
 */
export function toGrievanceAttachment(raw: unknown): GrievanceAttachment {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const id = str(r.attachment_id) ?? str(r.attachment) ?? str(r.name) ?? "";
  return {
    attachment_id: id,
    file_name: str(r.file_name) ?? id,
    mime_type: str(r.mime_type),
    size_bytes: num(r.size_bytes),
    document_type: str(r.document_type),
    scan_status: str(r.scan_status),
    scanned_at: str(r.scanned_at),
    uploaded_at: str(r.uploaded_at) ?? str(r.uploaded_on) ?? str(r.creation),
  };
}

/** The rows of an attachments answer: a list, or `{items}`. */
const attachmentRows = (data: unknown): GrievanceAttachment[] => {
  const rows = Array.isArray(data) ? data : data && typeof data === "object" && Array.isArray((data as { items?: unknown }).items) ? (data as { items: unknown[] }).items : [];
  return rows.map(toGrievanceAttachment).filter((a) => a.attachment_id);
};

/** Whether the attachment is a voice recording (MP3). */
export const isVoiceAttachment = (a: GrievanceAttachment) => a.mime_type?.startsWith("audio/") || /.mp3$/i.test(a.file_name);

const attachmentsPath = (ticketId: string) => `/da-services/grievances/${encodeURIComponent(ticketId)}/attachments`;

/**
 * POST /grievances/{ticket_id}/attachments (multipart, one file): attaches `file` to the grievance. A refusal (file
 * type, size, the 10-document limit) throws an ApiError carrying the Grievance Service's reason.
 */
export async function uploadGrievanceEvidence(ticketId: string, file: File, documentType?: string): Promise<GrievanceAttachment> {
  const body = new FormData();
  body.append("files", file, file.name);
  if (documentType) body.append("document_type", documentType);
  const uploaded = attachmentRows((await authRequest<{ data: unknown }>(attachmentsPath(ticketId), { method: "POST", body })).data)[0];
  if (!uploaded) throw new ApiError("The document was not attached. Try again.", 502);
  return uploaded;
}

/** GET /grievances/{ticket_id}/attachments: every document on the grievance, oldest first, with its scan status. */
export async function listGrievanceEvidence(ticketId: string): Promise<GrievanceAttachment[]> {
  return attachmentRows((await authRequest<{ data: unknown }>(attachmentsPath(ticketId))).data);
}

/**
 * GET /grievances/{ticket_id}/attachments/{attachment_id}/view: the file itself (raw bytes, not the JSON envelope).
 * 400 with the service's reason while its scan is not Clean, 404 when it is not on this ticket.
 */
const evidenceFilePath = (ticketId: string, attachmentId: string) => `${attachmentsPath(ticketId)}/${encodeURIComponent(attachmentId)}/view`;

export async function fetchGrievanceEvidenceFile(ticketId: string, attachmentId: string): Promise<Blob> {
  return (await fetchAuthFile(evidenceFilePath(ticketId, attachmentId), attachmentId)).blob;
}

/**
 * Opens a Clean document in `tab` (a window the caller opened during the click, so the browser does not block it), or
 * saves it when there is no tab or `download` is set.
 */
export async function openGrievanceEvidence(ticketId: string, attachment: GrievanceAttachment, { tab, download = false }: { tab?: Window | null; download?: boolean } = {}): Promise<void> {
  const path = evidenceFilePath(ticketId, attachment.attachment_id);
  const name = attachment.file_name || attachment.attachment_id;
  if (download) {
    tab?.close();
    await downloadAuthFile(path, name, "*/*");
    return;
  }
  await openAuthFile(path, name, tab ?? null);
}

/** What to show for a scan status, and the pill tone for it. */
export function evidenceScanLabel(status: string | null): { label: string; tone: "green" | "amber" | "red" } {
  if (status === "Clean") return { label: "Ready", tone: "green" };
  if (status === "Infected") return { label: "Blocked", tone: "red" };
  return { label: "Scanning", tone: "amber" };
}

// --- Farmer profile "Documents" tab ------------------------------------------------------------------------------

/** One evidence document uploaded from this browser. */
export interface EvidenceDocument {
  id: string;
  ticketId: string;
  name: string;
  size: number;
  /** File extension, lower case (e.g. "pdf"). */
  type: string;
  /** ISO time it was submitted. */
  uploadedAt: string;
}

interface EvidenceState {
  documents: EvidenceDocument[];
  add: (doc: EvidenceDocument) => void;
}

/**
 * DUMMY listing only: no API returns a farmer's documents yet, and grievances carry no farmer id. The upload itself is
 * real (uploadEvidenceDocument); this keeps the name, size and type of what this browser uploaded (never the file) so
 * the farmer profile's Documents tab can list it. Replace with the backend call once it is released.
 */
export const useEvidenceStore = create<EvidenceState>()(
  persist(
    (set) => ({
      documents: [],
      add: (doc) => set((s) => ({ documents: [doc, ...s.documents] })),
    }),
    { name: "da-grievance-evidence", storage: createJSONStorage(() => localStorage) },
  ),
);

/** Uploads one evidence document to the grievance, then notes it for the Documents tab. Throws when it is refused. */
export async function uploadEvidenceDocument(ticketId: string, file: File): Promise<EvidenceDocument> {
  const uploaded = await uploadGrievanceEvidence(ticketId, file);
  const doc: EvidenceDocument = {
    id: uploaded.attachment_id,
    ticketId,
    name: uploaded.file_name || file.name,
    size: uploaded.size_bytes ?? file.size,
    type: file.name.split(".").pop()?.toLowerCase() ?? "",
    uploadedAt: new Date().toISOString(),
  };
  useEvidenceStore.getState().add(doc);
  return doc;
}
