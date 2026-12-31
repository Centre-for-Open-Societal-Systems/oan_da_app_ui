import { fetchAuthFile } from "@/features/auth";
import { fetchAgentProfile, fetchProfileDocument, fetchRegistryDocument } from "@/features/profile";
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
 * - A file named by its document_id: GET /documents/{document_id}?registry=da gives its link (also for a file only
 *   uploaded for the request). Failing that, GET /profile/documents/{document_id}?da_id= gives a link once the file is on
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
  const type = file.photo ? PHOTO_TYPE : undefined;
  // The document store's own link first: it also has a file that is only uploaded for the request. When that route
  // cannot give it (not found, or failing), the record's route is asked.
  try {
    const doc = await fetchRegistryDocument(file.documentId);
    if (doc.url) return { url: doc.url, name: file.name, type };
  } catch (err) {
    if (err instanceof ApiError && (err.status === 401 || err.status === 403)) throw err;
  }
  try {
    const doc = await fetchProfileDocument(file.documentId, daId);
    return { url: doc.url, name: doc.name || file.name, type };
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
