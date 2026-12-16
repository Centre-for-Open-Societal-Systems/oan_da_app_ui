import { uploadProfileDocument } from "./api";

/** What tells one request from another: a request of one section, or (no section of its own) one of several groups. */
interface RequestPayload {
  userId: string;
  section?: string;
  action?: string;
  /** The changes of one section, or the groups of a request of several sections. */
  changes: unknown;
}

const keyOf = ({ userId, section, action, changes }: RequestPayload) => JSON.stringify([userId, section, action, changes]);

/**
 * The client_op_id of each change request a screen sends. POST /profile/change-requests answers the request already
 * created for an id, so the same request sent again (a retry after a timeout or a network error) must carry the id of
 * the first try: a new id would create a second request, or be refused against the first one (OPEN_REQUEST_EXISTS).
 * The id is kept per payload until `done` says the request went through; a different payload gets its own id.
 */
export function createRequestOps() {
  const ids = new Map<string, string>();
  return {
    idFor(request: RequestPayload): string {
      const key = keyOf(request);
      let id = ids.get(key);
      if (!id) {
        id = crypto.randomUUID();
        ids.set(key, id);
      }
      return id;
    },
    done(request: RequestPayload): void {
      ids.delete(keyOf(request));
    },
  };
}
export type RequestOps = ReturnType<typeof createRequestOps>;

type Uploaded = Awaited<ReturnType<typeof uploadProfileDocument>>;
const uploads = new WeakMap<File, Promise<Uploaded>>();

/**
 * uploadProfileDocument, once per picked file: when the request that names the document fails and the form is sent
 * again, the document already stored is used, so no orphan is left in the registry's document store (and the request
 * keeps its payload, hence its client_op_id). An upload that failed is tried again.
 */
export function uploadProfileDocumentOnce(file: File): Promise<Uploaded> {
  let upload = uploads.get(file);
  if (!upload) {
    upload = uploadProfileDocument(file);
    uploads.set(file, upload);
    upload.catch(() => uploads.get(file) === upload && uploads.delete(file));
  }
  return upload;
}
