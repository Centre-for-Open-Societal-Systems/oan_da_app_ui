import { fetchAuthFile } from "@/features/auth";
import { fetchAgentProfile, fetchProfileDocument } from "@/features/profile";
import { ApiError } from "@/lib/api";
import type { ChangeFile } from "./approvals";

/** The file to show: a signed link, or the file's bytes. */
export type OpenedChangeFile = { url: string; name: string; type?: string } | { blob: Blob; name: string };

/** A photo is an image whatever its link or name says (the registry's link carries no extension). */
const PHOTO_TYPE = "image/*";

const notFound = (err: unknown) => err instanceof ApiError && err.status === 404;

/**
 * The file of a photo or certificate change, for the reviewer to look at before deciding.
 * - The photo the record holds now: the DA's profile (GET /profile/agents/{da_id}) gives its link.
 * - A file named by its document_id: GET /profile/documents/{document_id}?da_id= gives a link once the file is on
 *   the DA's record (the old side of a change, or a change already applied). A file only uploaded for the request is
 *   not on the record yet (404); an older request keeps its own copy, read from GET /profile/change-requests/{id}/file.
 * Rejects with what to tell the reviewer when neither has the file.
 */
export async function openChangeFile(file: ChangeFile, { daId, requestId }: { daId?: string; requestId: string }): Promise<OpenedChangeFile> {
  if (file.currentPhoto) {
    if (!daId) throw new Error("The request does not name its DA, so the current photo cannot be opened.");
    const photo = (await fetchAgentProfile(daId)).profile.photo;
    if (!photo) throw new Error("The DA has no photo on their record now.");
    return { url: photo, name: file.name, type: PHOTO_TYPE };
  }
  if (!file.documentId) throw new Error("This change does not name a file.");
  try {
    const doc = await fetchProfileDocument(file.documentId, daId);
    return { url: doc.url, name: doc.name || file.name, type: file.photo ? PHOTO_TYPE : undefined };
  } catch (err) {
    if (!notFound(err)) throw err;
  }
  try {
    return await fetchAuthFile(`/da-services/profile/change-requests/${encodeURIComponent(requestId)}/file`, file.name);
  } catch (err) {
    if (!notFound(err)) throw err;
    throw new Error(`"${file.name}" cannot be opened yet: the server gives a link only for a file that is already on the DA's record, and this one is still waiting to be applied.`);
  }
}
