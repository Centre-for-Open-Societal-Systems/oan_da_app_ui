import type { Certificate } from "@/features/farmers";
import type { ProfileQualification } from "./api";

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
