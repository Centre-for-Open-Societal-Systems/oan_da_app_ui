"use client";

import { useEffect, useMemo, useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { useDocumentViewer } from "@/components/ui/DocumentViewer";
import { MENU_ICONS, RowMenu } from "@/components/ui/RowMenu";
import { CODE_ATTRIBUTES, useCodeName } from "@/features/codes";
import {
  certificateAddRequest,
  certificateDeleteRequest,
  describeProfileError,
  fetchProfileDocument,
  listProfileCertificates,
  recordAddRequest,
  recordDeleteRequest,
  recordUpdateRequest,
  uploadProfileDocumentOnce,
  type ProfileCertificate,
  type ProfileCertificateRow,
  type ProfileListRequest,
  type ProfileQualification,
} from "@/features/profile";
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
// lives only about an hour. GET /profile/certificates is read for the documents still waiting for verification: they
// count towards a record's limit.
export function QualificationsSection({ qualifications = [], daId, refreshKey = 0, onRequest, otherDa = false, whose = "your" }: Props) {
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
  /** The documents of each education record still waiting for verification: they count towards its limit. */
  const waitingByRecord = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const row of listedRows ?? []) {
      if (row.record_id && !row.document_id && row.status !== "Verified" && row.status !== "Rejected") counts[row.record_id] = (counts[row.record_id] ?? 0) + 1;
    }
    return counts;
  }, [listedRows]);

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
  // two requests, as the backend takes one section's change of a record at a time. The file goes to the registry's
  // document store first (once: a retry uses the file already stored), and the request names it by its document_id.
  const saveDetails = async ({ record, document }: EducationDetails) => {
    if (!onRequest) return;
    if (record) await onRequest(editing ? recordUpdateRequest(editing, record) : recordAddRequest(record), "education record");
    if (document && editing) {
      const uploaded = await uploadProfileDocumentOnce(document.file);
      await onRequest(certificateAddRequest(editing.id, { document_id: uploaded.document_id, file_name: uploaded.file_name, title: document.title }), "certificate");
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
          <Button type="button" variant="brand" size="md" onClick={() => setDetailsForm({ recordId: null })} className="w-fit shrink-0 gap-2">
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
                            { label: "Edit", onSelect: () => setDetailsForm({ recordId: q.id }) },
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
                </li>
              );
            })}
          </ul>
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
