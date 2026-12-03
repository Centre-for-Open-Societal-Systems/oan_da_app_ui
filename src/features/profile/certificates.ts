import type { Certificate } from "@/features/farmers";
import type { ProfileQualification } from "./api";

/** The certificates of a profile's education records as list rows; the id is the registry document_id. */
export function profileCertificates(qualifications: readonly ProfileQualification[]): Certificate[] {
  return qualifications.flatMap((q) =>
    (q.certificates ?? []).map((c) => ({
      id: c.document_id,
      title: c.name || "Certificate",
      status: "verified" as const,
      issuer: [q.education_level_label || q.education_level, q.passout_year ? `passed ${q.passout_year}` : null, q.is_main ? "main record" : null].filter(Boolean).join(" · ") || "DA Registry",
    })),
  );
}
