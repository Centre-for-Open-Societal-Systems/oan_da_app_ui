"use client";

import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { RowAction } from "@/components/ui/RowAction";
import { CODE_ATTRIBUTES, CodeSelect } from "@/features/codes";
import { formatFileSize } from "@/features/farmers";
import { describeChangeRequestError, MAX_CERTIFICATES_PER_RECORD, PROFILE_UPLOAD_MAX_BYTES, type EducationRecordInput, type ProfileCertificate, type ProfileQualification, useEditsNeedApproval } from "@/features/profile";

/** What the form sends: the record's level and year when they are new or changed, and a document when one was added. */
export interface EducationDetails {
  /** The level and passout year: always for a new record, for an edited one only when one of them changed. */
  record: EducationRecordInput | null;
  /** The document added to the record: its name and its file. Only for a record already on the profile. */
  document: { title: string; file: File } | null;
}

interface Props {
  isOpen: boolean;
  /** The record being edited; left out to add a new one. */
  record?: ProfileQualification | null;
  /** The record's documents still waiting for verification (GET /profile/certificates): they count towards its limit. */
  waiting?: number;
  onClose: () => void;
  /** Sends the change request(s); a refusal is shown in the form with the backend's message. */
  onSubmit: (details: EducationDetails) => Promise<void>;
  /** Opens a document of the record (its file link is asked for each time). */
  onViewDocument?: (document: ProfileCertificate) => void;
  /** Asks to remove a document of the record. */
  onRemoveDocument?: (document: ProfileCertificate) => void;
}

/** The earliest passout year the registry form takes (backend profile_lists.PASSOUT_FIRST_YEAR). */
const PASSOUT_FIRST_YEAR = 1950;
const FORM_ID = "education-details-form";
/** The file types POST /profile/uploads takes for a certificate. */
const ACCEPTED_TYPES = ["application/pdf", "image/jpeg", "image/png"];
const MAX_MB = PROFILE_UPLOAD_MAX_BYTES / (1024 * 1024);
/** The longest document name the backend takes (certificate `title`). */
const TITLE_MAX = 100;

// "Add Education Details": an education record with its level, passout year and its certificates & documents, in one
// form, as the DA Registry's own "Add education record" form has it. The same form edits a record.
// What it can send follows the backend: a document belongs to a record that is already on the profile, and one
// request carries one document. So a new record is sent with its level and year (its documents are added once it is
// approved, from Edit), and an edit sends the changed level / year and, when a file was added, that one document.
export function EducationDetailsModal({ isOpen, record = null, waiting = 0, onClose, onSubmit, onViewDocument, onRemoveDocument }: Props) {
  const needsApproval = useEditsNeedApproval();
  const inputRef = useRef<HTMLInputElement>(null);
  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);
  const [level, setLevel] = useState("");
  const [year, setYear] = useState("");
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Each opening starts from the record being edited, or empty for a new one.
  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen);
    if (isOpen) {
      setLevel(record?.education_level ?? "");
      setYear(record?.passout_year ? String(record.passout_year) : "");
      setTitle("");
      setFile(null);
      setError(null);
    }
  }

  const documents = record?.certificates ?? [];
  /** The documents the record holds plus those waiting for verification: each takes one of its places. */
  const held = documents.length + waiting;
  const full = held >= MAX_CERTIFICATES_PER_RECORD;

  const pickFile = (e: ChangeEvent<HTMLInputElement>) => {
    const candidate = e.target.files?.[0];
    e.target.value = "";
    if (!candidate) return;
    if (!ACCEPTED_TYPES.includes(candidate.type)) return setError("Only PDF, JPG or PNG files are supported.");
    if (candidate.size > PROFILE_UPLOAD_MAX_BYTES) return setError(`File must be ${MAX_MB} MB or smaller.`);
    setError(null);
    setFile(candidate);
  };

  const close = () => {
    if (saving) return;
    setError(null);
    onClose();
  };

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (saving) return;
    const passoutYear = Number(year);
    if (!level) return setError("Please select the education level.");
    if (!/^\d{4}$/.test(year.trim()) || passoutYear < PASSOUT_FIRST_YEAR || passoutYear > new Date().getFullYear()) {
      return setError(`Enter the passout year as four digits, ${PASSOUT_FIRST_YEAR} or later.`);
    }
    const name = title.trim();
    if (file && !name) return setError("Enter the document name for the file you added.");
    if (name && !file) return setError("Add the file for the document name, or clear the name.");
    const recordChanged = !record || level !== (record.education_level ?? "") || passoutYear !== Number(record.passout_year);
    if (!recordChanged && !file) return setError("Change a detail or add a document before saving.");
    setError(null);
    setSaving(true);
    try {
      await onSubmit({ record: recordChanged ? { education_level: level, passout_year: passoutYear } : null, document: file ? { title: name, file } : null });
      onClose();
    } catch (err) {
      setError(describeChangeRequestError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={close}
      title={record ? "Edit Education Details" : "Add Education Details"}
      size="lg"
      bodyClassName="px-4 py-4 sm:px-6"
      footer={
        <>
          <Button type="button" variant="outline" onClick={close} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form={FORM_ID} variant="brand" disabled={saving}>
            {saving ? "Saving…" : "Save"}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} className="flex flex-col gap-5" onSubmit={submit}>
        {error && <Banner tone="error">{error}</Banner>}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Education level" htmlFor="edu-level" required>
            <CodeSelect
              attribute={CODE_ATTRIBUTES.educationLevel}
              label="Education level"
              id="edu-level"
              className="h-10"
              value={level}
              onChange={(code) => {
                setLevel(code);
                setError(null);
              }}
              required
            />
          </FormField>
          <FormField label="Passout year" htmlFor="edu-year" required hint="The year as on the certificate, e.g. 2015.">
            <Input
              id="edu-year"
              inputMode="numeric"
              maxLength={4}
              className="h-10"
              value={year}
              onChange={(e) => {
                setYear(e.target.value.replace(/\D/g, ""));
                setError(null);
              }}
              placeholder="e.g. 2015"
              required
            />
          </FormField>
        </div>

        <div className="flex flex-col gap-3">
          <h3 className="text-[14.5px] font-semibold text-ink">Certificates &amp; documents</h3>

          {/* The documents already on the record. */}
          {documents.length > 0 && (
            <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-white">
              {documents.map((d) => (
                <li key={d.document_id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3.5 py-2.5">
                  <span className="min-w-0 break-words text-[13.5px] font-medium text-ink">{d.name || "Document"}</span>
                  <span className="flex shrink-0 items-center gap-3">
                    {onViewDocument && (
                      <RowAction icon="view" onClick={() => onViewDocument(d)}>
                        View
                      </RowAction>
                    )}
                    {onRemoveDocument && (
                      <RowAction tone="danger" icon="remove" onClick={() => onRemoveDocument(d)}>
                        Remove
                      </RowAction>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {waiting > 0 && (
            <p className="text-[12.5px] text-ink-soft">
              {waiting === 1 ? "1 document is" : `${waiting} documents are`} waiting for verification.
            </p>
          )}

          {!record ? (
            // A document belongs to a record that is on the profile: a new record has none until it is approved.
            <p className="rounded-lg border border-line bg-surface px-3.5 py-3 text-[13px] text-ink-soft">
              Documents can be attached once this education record is approved: open it with Edit and add the file there.
            </p>
          ) : full ? (
            <p className="rounded-lg border border-line bg-surface px-3.5 py-3 text-[13px] text-ink-soft">
              This education record already has {MAX_CERTIFICATES_PER_RECORD} documents{waiting ? `, ${waiting} of them waiting for verification` : ""}. Remove one to add another.
            </p>
          ) : (
            <>
              <FormField label="Document name" htmlFor="edu-doc-name" required={!!file}>
                <Input
                  id="edu-doc-name"
                  className="h-10"
                  maxLength={TITLE_MAX}
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    setError(null);
                  }}
                  placeholder="For example BSc degree certificate"
                />
              </FormField>
              {file ? (
                <div className="flex items-center gap-3 rounded-lg border border-brand-border bg-brand-mint px-3.5 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13.5px] font-semibold text-ink">{file.name}</p>
                    <p className="mt-0.5 text-[12.5px] text-ink-soft">{formatFileSize(file.size)}</p>
                  </div>
                  <RowAction tone="danger" icon="remove" onClick={() => setFile(null)}>
                    Remove
                  </RowAction>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  className="w-fit rounded-lg border border-dashed border-gray-300 bg-surface-alt px-3.5 py-2 text-[13.5px] font-semibold text-ink-soft transition-colors hover:border-brand-green/50 hover:text-brand-green"
                >
                  + Add file
                </button>
              )}
              <input ref={inputRef} type="file" accept="application/pdf,image/jpeg,image/png" className="hidden" onChange={pickFile} />
              <p className="text-[12.5px] leading-relaxed text-ink-soft">
                Enter the document name, then add its file (PDF, JPG or PNG, up to {MAX_MB} MB). A record holds up to {MAX_CERTIFICATES_PER_RECORD} documents; one is added at a time, and this record has {held}.
              </p>
            </>
          )}
        </div>

        {needsApproval && <Banner tone="warning">This is sent as a request for approval. The profile shows the change once it is approved.</Banner>}
      </form>
    </Modal>
  );
}
