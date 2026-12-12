import type { Certificate } from "@/features/farmers";
import type { ProfileCertificateRow, ProfileQualification } from "./api";

/**
 * The certificates of a profile's education records as list rows; the id is the registry document_id. An education
 * level comes as its DA_EDUCATION_LEVEL code: `levelName` gives the name to show, else the code is shown.
 */
export function profileCertificates(qualifications: readonly ProfileQualification[], levelName: (code?: string | null) => string = (code) => code ?? ""): Certificate[] {
  return qualifications.flatMap((q) =>
    (q.certificates ?? []).map((c) => ({
      id: c.document_id,
      title: c.name || "Certificate",
      status: "verified" as const,
      issuer: [levelName(q.education_level), q.passout_year ? `passed ${q.passout_year}` : null, q.is_main ? "main record" : null].filter(Boolean).join(" · ") || "DA Registry",
    })),
  );
}

/** The id of a list row that has no registry document yet (it waits for verification, or was rejected). */
const WAITING_ID_PREFIX = "request:";
/** Whether a certificate row has a registry document to open or remove (see certificateRows). */
export const hasRegistryDocument = (certificate: Pick<Certificate, "id">) => !certificate.id.startsWith(WAITING_ID_PREFIX);

/**
 * GET /profile/certificates as list rows: the verified ones (id = the registry document_id) with the details DA
 * Services keeps, then those waiting for verification and the rejected ones (id = "request:<change request>").
 */
export function certificateRows(rows: readonly ProfileCertificateRow[]): Certificate[] {
  return rows.map((row, index) => ({
    id: row.document_id || `${WAITING_ID_PREFIX}${row.change_request ?? index}`,
    title: row.title || row.file_name || "Certificate",
    status: row.status === "Verified" ? "verified" : row.status === "Rejected" ? "rejected" : "pending",
    // The upload form asks for the issue year only (sent as that year's first day), so the year is what is shown.
    issuer: [row.issuer, row.issued_on ? `issued ${row.issued_on.slice(0, 4)}` : null, row.expires_on ? `expires ${row.expires_on}` : null].filter(Boolean).join(" · ") || (row.file_name ?? "DA Registry"),
  }));
}
