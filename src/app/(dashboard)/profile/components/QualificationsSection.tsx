"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { useDocumentViewer } from "@/components/ui/DocumentViewer";
import { MENU_ICONS, RowMenu } from "@/components/ui/RowMenu";
import { CODE_ATTRIBUTES, useCodeName } from "@/features/codes";
import { CERTIFICATE_BADGE } from "@/features/farmers";
import {
  certificateAddRequest,
  certificateDeleteRequest,
  describeChangeRequestError,
  describeProfileError,
  fetchProfileDocument,
  listProfileCertificates,
  recordAddRequest,
  recordDeleteRequest,
  recordUpdateRequest,
  unverifiedCertificates,
  uploadProfileDocumentOnce,
  type ProfileCertificate,
  type ProfileCertificateRow,
  type ProfileListRequest,
  type ProfileQualification,
  type UnverifiedCertificate, useEditsNeedApproval } from "@/features/profile";
import { logFailedRequest } from "@/lib/devLog";
import { ConfirmRequestModal } from "./ConfirmRequestModal";
import { EducationDetailsModal, type EducationDetails } from "./EducationDetailsModal";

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

/** What is being removed: an education record, or one document of a record. */
type Removal = { kind: "record"; record: ProfileQualification } | { kind: "certificate"; recordId: string; certificate: ProfileCertificate };

// The education records as the registry holds them, each with its documents. "Add Education Details" opens one form for
// a record's level, passout year and documents; a record's Edit opens the same form on that record, where its documents
// are viewed, added and removed. Every change is sent as a change request (sections "Education records" and
// "Certificates"). A document's file link is asked for on every View (GET /profile/documents/{document_id}) because it
// lives only about an hour. GET /profile/certificates is read for the documents that are not on the record: those
// waiting for verification (they count towards a record's limit) and the rejected ones, listed under their record.
export function QualificationsSection({ qualifications = [], daId, refreshKey = 0, onRequest, otherDa = false, whose = "your" }: Props) {
  const needsApproval = useEditsNeedApproval();
  // An education level comes as its DA_EDUCATION_LEVEL code; its name is read from Master Data.
  const levelName = useCodeName(CODE_ATTRIBUTES.educationLevel);
  const [listed, setListed] = useState<{ key: string; rows: ProfileCertificateRow[] } | null>(null);
  // The education details form: closed, open for a new record, or open on the record being edited.
  const [detailsForm, setDetailsForm] = useState<{ recordId: string | null } | null>(null);
  const [removing, setRemoving] = useState<Removal | null>(null);
  const [viewError, setViewError] = useState<string | null>(null);
  const { showLink, viewer } = useDocumentViewer();

  const listKey = `${daId ?? ""}:${refreshKey}`;
  useEffect(() => {
    if (!daId) return;
    let current = true;
    listProfileCertificates(daId).then(
      (rows) => current && setListed({ key: listKey, rows }),
      // Without it the documents waiting for verification are not counted; the backend still keeps a record's limit.
      (err: unknown) => logFailedRequest("Profile certificates", err),
    );
    return () => {
      current = false;
    };
  }, [daId, listKey]);

  // Only the list read for this DA and this refresh: an older one is not used while the new one loads.
  const listedRows = listed?.key === listKey ? listed.rows : null;
  /** The documents waiting for verification and the rejected ones: they are not on the record, so not in `qualifications`. */
  const unverified = useMemo(() => unverifiedCertificates(listedRows ?? []), [listedRows]);
  /** The documents of each education record still waiting for verification: they count towards its limit. */
  const waitingByRecord = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const u of unverified) {
      if (u.recordId && u.status === "pending") counts[u.recordId] = (counts[u.recordId] ?? 0) + 1;
    }
    return counts;
  }, [unverified]);
  /** Those that name no education record of this profile (none, or one that is gone): listed below the records. */
  const unplaced = useMemo(() => unverified.filter((u) => !u.recordId || !qualifications.some((q) => q.id === u.recordId)), [unverified, qualifications]);
  // The record change the open form has already sent (its request, as text). When the document after it fails and
  // Save is pressed again, only the document is sent: the same change sent twice would make a second request.
  const sentRecord = useRef<string | null>(null);
  const openForm = (recordId: string | null) => {
    sentRecord.current = null;
    setDetailsForm({ recordId });
  };

  /** The record the form is open on; null for a new record (or once the record is gone from the profile). */
  const editing = detailsForm?.recordId ? (qualifications.find((q) => q.id === detailsForm.recordId) ?? null) : null;

  const viewDocument = async (doc: ProfileCertificate) => {
    setViewError(null);
    // The signed link is shown in a dialog on this page (the image whole, a PDF in the browser's viewer).
    try {
      const { url, name } = await fetchProfileDocument(doc.document_id, otherDa ? daId : undefined);
      showLink(url, name || doc.name);
    } catch (err) {
      setViewError(describeProfileError(err));
    }
  };

  // A new record is one request (its level and year). An edit sends the changed level / year, then the document added:
  // two requests. The file goes to the registry's document store before either (once: a retry uses the file already
  // stored), so a file that is refused leaves nothing sent; the document's request names it by its document_id.
  // When the record's request went through and the document's did not, the form stays open and says so, and Save then
  // sends the document alone (sentRecord).
  const saveDetails = async ({ record, document }: EducationDetails) => {
    if (!onRequest) return;
    const uploaded = document && editing ? await uploadProfileDocumentOnce(document.file) : null;
    let recordSent = false;
    if (record) {
      const request = editing ? recordUpdateRequest(editing, record) : recordAddRequest(record);
      const key = JSON.stringify(request);
      recordSent = sentRecord.current === key;
      if (!recordSent) {
        await onRequest(request, "education record");
        sentRecord.current = key;
        recordSent = true;
      }
    }
    if (!uploaded || !document || !editing) return;
    try {
      await onRequest(certificateAddRequest(editing.id, { document_id: uploaded.document_id, file_name: uploaded.file_name, title: document.title }), "certificate");
    } catch (err) {
      if (!recordSent) throw err;
      throw new Error(`The education level and passout year were ${needsApproval ? "sent for approval" : "saved"}. The document was not sent: ${describeChangeRequestError(err).replace(/\.$/, "")}. Press Save to send it again.`);
    }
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
              {qualifications.length}
            </span>
          </div>
          <p className="mt-0.5 text-[12.5px] text-ink-soft">Education records and their documents</p>
        </div>
        {onRequest && (
          <Button type="button" variant="brand" size="md" onClick={() => openForm(null)} className="w-fit shrink-0 gap-2">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
            Add Education Details
          </Button>
        )}
      </div>

      <div className="flex flex-col gap-3 p-5 sm:p-6">
        {/* The education records as the DA Registry holds them (its "DA education records" section). */}
        <h3 className="text-[15px] font-semibold text-ink">Education records</h3>
        {viewError && (
          <Banner tone="error" onDismiss={() => setViewError(null)}>
            {viewError}
          </Banner>
        )}
        {qualifications.length === 0 ? (
          <p className="rounded-xl border border-line bg-white px-4 py-3.5 text-[13px] text-muted shadow-2xs">No education records on {whose} record yet.</p>
        ) : (
          <ul className="overflow-hidden rounded-xl border border-line bg-white shadow-2xs divide-y divide-line">
            {qualifications.map((q) => {
              const documents = q.certificates ?? [];
              return (
                <li key={q.id} className="px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                    <span className="flex items-center gap-2 text-[14px] font-semibold text-ink">
                      {levelName(q.education_level) || "—"}
                      {q.is_main && <span className="rounded-[12px] border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700">Main</span>}
                    </span>
                    <span className="flex items-center gap-3 text-[13px] text-ink-soft">
                      <span>
                        {q.passout_year ? `Passed ${q.passout_year}` : "Passout year not set"} · {documents.length} document{documents.length === 1 ? "" : "s"}
                      </span>
                      {onRequest && (
                        <RowMenu
                          openOnHover
                          label={`Actions for ${levelName(q.education_level) || "education record"}`}
                          items={[
                            { label: "Edit", onSelect: () => openForm(q.id) },
                            { label: "Remove", icon: MENU_ICONS.cancel, tone: "danger", onSelect: () => setRemoving({ kind: "record", record: q }) },
                          ]}
                        />
                      )}
                    </span>
                  </div>
                  {/* The record's documents by name: each opens on this page. */}
                  {documents.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px]">
                      {documents.map((d) => (
                        <button key={d.document_id} type="button" onClick={() => void viewDocument(d)} className="max-w-full truncate font-medium text-brand-green underline-offset-2 hover:underline" title={`View ${d.name}`}>
                          {d.name || "Document"}
                        </button>
                      ))}
                    </div>
                  )}
                  <UnverifiedDocuments documents={unverified.filter((u) => u.recordId === q.id)} className="mt-2" />
                </li>
              );
            })}
          </ul>
        )}
        {unplaced.length > 0 && (
          <div className="rounded-xl border border-line bg-white px-4 py-3 shadow-2xs">
            <p className="text-[13px] font-semibold text-ink">Other documents sent</p>
            <UnverifiedDocuments documents={unplaced} className="mt-1.5" />
          </div>
        )}
      </div>

      {viewer}
      <EducationDetailsModal
        isOpen={detailsForm !== null}
        record={editing}
        waiting={editing ? (waitingByRecord[editing.id] ?? 0) : 0}
        onClose={() => setDetailsForm(null)}
        onSubmit={saveDetails}
        onViewDocument={(doc) => void viewDocument(doc)}
        onRemoveDocument={
          editing
            ? (doc) => {
                // The form closes: the removal is confirmed in its own dialog.
                setDetailsForm(null);
                setRemoving({ kind: "certificate", recordId: editing.id, certificate: doc });
              }
            : undefined
        }
      />
      <ConfirmRequestModal
        subject={
          removing
            ? removing.kind === "record"
              ? { title: "Remove Education Record", message: `Ask to remove the ${levelName(removing.record.education_level) || "education"} record${removing.record.passout_year ? ` (passed ${removing.record.passout_year})` : ""} from ${whose} record?` }
              : { title: "Remove Document", message: `Ask to remove the document ${removing.certificate.name || removing.certificate.document_id} from ${whose} record?` }
            : null
        }
        onClose={() => setRemoving(null)}
        onConfirm={confirmRemoval}
      />
    </Card>
  );
}

/** The documents sent for a record that are not on it: each by name with "Pending verification" or "Rejected". They have no file to open. */
function UnverifiedDocuments({ documents, className }: { documents: UnverifiedCertificate[]; className?: string }) {
  if (documents.length === 0) return null;
  return (
    <ul className={`flex flex-col gap-1.5 ${className ?? ""}`}>
      {documents.map((d) => {
        const badge = CERTIFICATE_BADGE[d.status];
        return (
          <li key={d.key} className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12.5px] text-ink-soft">
            <span className="min-w-0 break-words">{d.title}</span>
            <span className={`inline-flex items-center rounded-[12px] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${badge.className}`}>{badge.label}</span>
          </li>
        );
      })}
    </ul>
  );
}
