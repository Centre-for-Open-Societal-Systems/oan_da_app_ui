import type { ProfileCertificateRow } from "./api";

/** A certificate that is not on the registry record: it waits for verification, or it was rejected. */
export interface UnverifiedCertificate {
  key: string;
  /** The document name given on upload, else the file's name. */
  title: string;
  status: "pending" | "rejected";
  /** The education record it was sent for; null when DA Services does not name one. */
  recordId: string | null;
}

/**
 * The rows of GET /profile/certificates that are not on the registry record: those waiting for verification and the
 * rejected ones, in the order sent. The verified ones are left out: they come with the profile's education records.
 */
export function unverifiedCertificates(rows: readonly ProfileCertificateRow[]): UnverifiedCertificate[] {
  return rows.flatMap((row, index) =>
    row.document_id || row.status === "Verified"
      ? []
      : [
          {
            key: `${row.change_request ?? "row"}:${index}`,
            title: row.title || row.file_name || "Document",
            status: row.status === "Rejected" ? ("rejected" as const) : ("pending" as const),
            recordId: row.record_id || null,
          },
        ],
  );
}
