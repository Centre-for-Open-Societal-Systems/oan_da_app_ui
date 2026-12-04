"use client";

import { useEffect, useMemo, useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { EmptyState } from "@/components/ui/EmptyState";
import { Spinner } from "@/components/ui/Spinner";
import { CertificateDocuments, type Certificate } from "@/features/farmers";
import { CODE_ATTRIBUTES, codeName, useCodeLists } from "@/features/codes";
import { describeProfileError, fetchAgentProfile, fetchProfileDocument, profileCertificates, type ProfileQualification } from "@/features/profile";

type Loaded = { qualifications: ProfileQualification[] } | { error: string } | null;

// The Documents tab: the DA's education records and certificates as My Profile shows them, read from the DA's own
// registry profile (GET /profile/agents/{da_id}). A certificate opens through a short-lived link asked for on every
// View (GET /profile/documents/{document_id}?da_id=). Read-only: uploads happen on the DA's own profile.
export function AgentDocuments({ daId }: { daId: string }) {
  const [loaded, setLoaded] = useState<Loaded>(null);
  const [attempt, setAttempt] = useState(0);
  const [viewError, setViewError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    fetchAgentProfile(daId).then(
      (p) => current && setLoaded({ qualifications: p.profile.qualifications ?? [] }),
      (err: unknown) => current && setLoaded({ error: describeProfileError(err) }),
    );
    return () => {
      current = false;
    };
  }, [daId, attempt]);

  const qualifications = useMemo(() => (loaded && "qualifications" in loaded ? loaded.qualifications : []), [loaded]);
  // An education level comes as its DA_EDUCATION_LEVEL code; its name is read from Master Data.
  const levels = useCodeLists([CODE_ATTRIBUTES.educationLevel])[CODE_ATTRIBUTES.educationLevel];
  const certificates = useMemo(() => profileCertificates(qualifications, (code) => codeName(levels, code)), [qualifications, levels]);

  const viewCertificate = async (cert: Certificate) => {
    setViewError(null);
    // Open the tab inside the click so the browser does not block it, then point it at the signed link.
    const tab = window.open("", "_blank");
    try {
      const { url } = await fetchProfileDocument(cert.id, daId);
      if (tab) {
        tab.opener = null;
        tab.location.href = url;
      } else {
        window.open(url, "_blank", "noopener,noreferrer");
      }
    } catch (err) {
      tab?.close();
      setViewError(describeProfileError(err));
    }
  };

  if (loaded === null) {
    return (
      <div className="flex items-center justify-center gap-2 py-10 text-[13px] text-muted">
        <Spinner /> Loading documents…
      </div>
    );
  }
  if ("error" in loaded) {
    return <EmptyState tone="error" title="Documents could not be loaded" hint={loaded.error} actionLabel="Try again" onAction={() => setAttempt((n) => n + 1)} />;
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <h3 className="text-[15px] font-semibold text-ink">Education records</h3>
        {qualifications.length === 0 ? (
          <p className="rounded-xl border border-line bg-white px-4 py-3.5 text-[13px] text-muted shadow-2xs">No education records on this DA&apos;s record yet.</p>
        ) : (
          <ul className="overflow-hidden rounded-xl border border-line bg-white shadow-2xs divide-y divide-line">
            {qualifications.map((q) => (
              <li key={q.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3">
                <span className="flex items-center gap-2 text-[14px] font-semibold text-ink">
                  {codeName(levels, q.education_level) || "—"}
                  {q.is_main && <span className="rounded-[12px] border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700">Main</span>}
                </span>
                <span className="text-[13px] text-ink-soft">
                  {q.passout_year ? `Passed ${q.passout_year}` : "Passout year not set"} · {(q.certificates ?? []).length} certificate{(q.certificates ?? []).length === 1 ? "" : "s"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {viewError && (
        <Banner tone="error" onDismiss={() => setViewError(null)}>
          {viewError}
        </Banner>
      )}
      <CertificateDocuments certificates={certificates} onView={viewCertificate} emptyText="No certificates on this DA's record yet." className="border-t border-line pt-6" />
    </div>
  );
}
