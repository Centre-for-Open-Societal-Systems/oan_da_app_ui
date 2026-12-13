"use client";

import { useEffect, useMemo, useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { MENU_ICONS, RowMenu } from "@/components/ui/RowMenu";
import { CODE_ATTRIBUTES, useCodeName } from "@/features/codes";
import { CertificateDocuments, type Certificate } from "@/features/farmers";
import {
  certificateAddRequest,
  certificateDeleteRequest,
  certificateRows,
  describeProfileError,
  fetchProfileDocument,
  hasRegistryDocument,
  listProfileCertificates,
  profileCertificates,
  recordAddRequest,
  recordDeleteRequest,
  recordUpdateRequest,
  uploadProfileDocumentOnce,
  type EducationRecordInput,
  type ProfileCertificate,
  type ProfileCertificateRow,
  type ProfileListRequest,
  type ProfileQualification,
} from "@/features/profile";
import { logFailedRequest } from "@/lib/devLog";
import { ConfirmRequestModal } from "./ConfirmRequestModal";
import { EducationRecordModal } from "./EducationRecordModal";
import { UploadCertificateModal, type CertificateUpload } from "./UploadCertificateModal";

interface Props {
  /** The education records with their certificates (GET /profile/my_profile). */
  qualifications?: ProfileQualification[];
  /** The DA-ID of the record shown: GET /profile/certificates needs it named. */
  daId?: string;
  /** Bumped by the page after a request is sent, so the certificates are read again. */
  refreshKey?: number;
  /** Sends a change request for the record shown; left out for a viewer who only reads it. */
  onRequest?: (request: ProfileListRequest, label: string) => Promise<void>;
  /** True on another DA's profile (a Supervisor's view): a certificate link is then asked for with that DA's id. */
  otherDa?: boolean;
  /** Whose record the texts speak of: "your" on My Profile (the default), "this DA's" on another DA's profile. */
  whose?: string;
}

/** What is being removed: an education record, or one certificate of a record. */
type Removal = { kind: "record"; record: ProfileQualification } | { kind: "certificate"; recordId: string; certificate: ProfileCertificate };

// The education records and their certificates as the registry holds them. Adding, editing or removing a record, and
// uploading or removing a certificate, each send a change request (sections "Education records" and "Certificates").
// The certificates come from GET /profile/certificates: the verified ones, then those waiting for verification and the
// rejected ones; when that cannot be read, the verified ones of the records are shown. A certificate's file link is
// asked for on every View (GET /profile/documents/{document_id}) because it lives only about an hour.
export function QualificationsSection({ qualifications = [], daId, refreshKey = 0, onRequest, otherDa = false, whose = "your" }: Props) {
  // An education level comes as its DA_EDUCATION_LEVEL code; its name is read from Master Data.
  const levelName = useCodeName(CODE_ATTRIBUTES.educationLevel);
  const [listed, setListed] = useState<{ key: string; rows: ProfileCertificateRow[] } | null>(null);
  // The record form: closed, open for a new record, or open on the record being edited.
  const [recordForm, setRecordForm] = useState<{ record: ProfileQualification | null } | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [removing, setRemoving] = useState<Removal | null>(null);
  const [viewError, setViewError] = useState<string | null>(null);

  const listKey = `${daId ?? ""}:${refreshKey}`;
  useEffect(() => {
    if (!daId) return;
    let current = true;
    listProfileCertificates(daId).then(
      (rows) => current && setListed({ key: listKey, rows }),
      // The verified certificates of the records are shown instead.
      (err: unknown) => logFailedRequest("Profile certificates", err),
    );
    return () => {
      current = false;
    };
  }, [daId, listKey]);

  const fromRecords = useMemo(() => profileCertificates(qualifications, levelName), [qualifications, levelName]);
  // Only the list read for this DA and this refresh: an older one (another DA's, or from before a request was sent)
  // is not shown while the new one loads, or when it cannot be read.
  const listedRows = listed?.key === listKey ? listed.rows : null;
  const certificates = useMemo(() => (listedRows ? certificateRows(listedRows) : fromRecords), [listedRows, fromRecords]);
  /** The certificates of each education record still waiting for verification: they count towards its limit. */
  const waitingByRecord = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const row of listedRows ?? []) {
      if (row.record_id && !row.document_id && row.status !== "Verified" && row.status !== "Rejected") counts[row.record_id] = (counts[row.record_id] ?? 0) + 1;
    }
    return counts;
  }, [listedRows]);
  /** Where each certificate on the record lives: its education record and its registry entry, by document_id. */
  const onRecord = useMemo(() => {
    const found = new Map<string, { recordId: string; certificate: ProfileCertificate }>();
    for (const q of qualifications) for (const c of q.certificates ?? []) found.set(c.document_id, { recordId: q.id, certificate: c });
    return found;
  }, [qualifications]);

  const viewCertificate = async (cert: Certificate) => {
    setViewError(null);
    // Open the tab inside the click so the browser does not block it, then point it at the signed link.
    const tab = window.open("", "_blank");
    try {
      const { url } = await fetchProfileDocument(cert.id, otherDa ? daId : undefined);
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

  const saveRecord = async (input: EducationRecordInput) => {
    if (!onRequest) return;
    await onRequest(recordForm?.record ? recordUpdateRequest(recordForm.record, input) : recordAddRequest(input), "education record");
  };

  // The file goes to the registry's document store first; the request then names it by its document_id.
  const uploadCertificate = async ({ recordId, file, title, issueYear }: CertificateUpload) => {
    if (!onRequest) return;
    // Sent again after a failed request, the file already stored is used (no second upload).
    const uploaded = await uploadProfileDocumentOnce(file);
    // The backend keeps the issue as a date (issued_on): the form asks for the year only, sent as its first day.
    const issuedOn = issueYear ? `${issueYear}-01-01` : undefined;
    await onRequest(certificateAddRequest(recordId, { document_id: uploaded.document_id, file_name: uploaded.file_name, title, issued_on: issuedOn }), "certificate");
  };

  const confirmRemoval = async () => {
    if (!removing || !onRequest) return;
    if (removing.kind === "record") await onRequest(recordDeleteRequest(removing.record), "education record");
    else await onRequest(certificateDeleteRequest(removing.recordId, removing.certificate), "certificate");
  };

  return (
    <Card className="overflow-hidden p-0 shadow-card">
      <div className="flex flex-col gap-3 border-b border-line bg-surface/40 px-5 py-3.5 sm:px-6 sm:py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-[15px] font-semibold text-ink">Qualifications &amp; learning</h2>
            <span className="rounded-full border border-line bg-white px-2 py-0.5 text-[11px] font-semibold text-ink-soft shadow-2xs">
              {certificates.length}
            </span>
          </div>
          <p className="mt-0.5 text-[12.5px] text-ink-soft">Education records and certified credentials</p>
        </div>
        {onRequest && (
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="brandOutline" size="md" onClick={() => setRecordForm({ record: null })} className="w-fit shrink-0">
              + Add education record
            </Button>
            <Button
              type="button"
              variant="brand"
              size="md"
              onClick={() => setIsUploading(true)}
              disabled={qualifications.length === 0}
              title={qualifications.length === 0 ? "Add an education record first: a certificate belongs to one." : undefined}
              className="w-fit shrink-0 gap-2"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12" />
              </svg>
              Upload certificate
            </Button>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-6 p-5 sm:p-6">
        {/* The education records as the DA Registry holds them (its "DA education records" section). */}
        <div className="flex flex-col gap-3">
          <h3 className="text-[15px] font-semibold text-ink">Education records</h3>
          {qualifications.length === 0 ? (
            <p className="rounded-xl border border-line bg-white px-4 py-3.5 text-[13px] text-muted shadow-2xs">No education records on {whose} record yet.</p>
          ) : (
            <ul className="overflow-hidden rounded-xl border border-line bg-white shadow-2xs divide-y divide-line">
              {qualifications.map((q) => (
                <li key={q.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3">
                  <span className="flex items-center gap-2 text-[14px] font-semibold text-ink">
                    {levelName(q.education_level) || "—"}
                    {q.is_main && <span className="rounded-[12px] border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700">Main</span>}
                  </span>
                  <span className="flex items-center gap-3 text-[13px] text-ink-soft">
                    <span>
                      {q.passout_year ? `Passed ${q.passout_year}` : "Passout year not set"} · {(q.certificates ?? []).length} certificate{(q.certificates ?? []).length === 1 ? "" : "s"}
                    </span>
                    {onRequest && (
                      <RowMenu
                        openOnHover
                        label={`Actions for ${levelName(q.education_level) || "education record"}`}
                        items={[
                          { label: "Edit", onSelect: () => setRecordForm({ record: q }) },
                          { label: "Remove", icon: MENU_ICONS.cancel, tone: "danger", onSelect: () => setRemoving({ kind: "record", record: q }) },
                        ]}
                      />
                    )}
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
        {/* A certificate waiting for verification, or rejected, has no registry document yet: it cannot be opened or removed. */}
        <CertificateDocuments
          certificates={certificates}
          onView={viewCertificate}
          canView={hasRegistryDocument}
          onRemove={
            onRequest
              ? (cert) => {
                  const found = onRecord.get(cert.id);
                  if (found) setRemoving({ kind: "certificate", ...found });
                }
              : undefined
          }
          canRemove={(cert) => onRecord.has(cert.id)}
          description={onRequest ? "Uploaded certificates are sent for verification." : undefined}
          emptyText={`No certificates on ${whose} record yet.`}
          className="border-t border-line pt-6"
        />
      </div>

      <EducationRecordModal isOpen={recordForm !== null} record={recordForm?.record} onClose={() => setRecordForm(null)} onSubmit={saveRecord} />
      <UploadCertificateModal isOpen={isUploading} records={qualifications} waitingByRecord={waitingByRecord} levelName={levelName} onClose={() => setIsUploading(false)} onSubmit={uploadCertificate} />
      <ConfirmRequestModal
        subject={
          removing
            ? removing.kind === "record"
              ? { title: "Remove Education Record", message: `Ask to remove the ${levelName(removing.record.education_level) || "education"} record${removing.record.passout_year ? ` (passed ${removing.record.passout_year})` : ""} from ${whose} record?` }
              : { title: "Remove Certificate", message: `Ask to remove the certificate ${removing.certificate.name || removing.certificate.document_id} from ${whose} record?` }
            : null
        }
        onClose={() => setRemoving(null)}
        onConfirm={confirmRemoval}
      />
    </Card>
  );
}
