"use client";

import { useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { RowAction } from "@/components/ui/RowAction";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Banner } from "@/components/ui/Banner";
import { cn } from "@/lib/utils";
import { formatFileSize } from "@/features/farmers";
import { describeChangeRequestError, MAX_CERTIFICATES_PER_RECORD, PROFILE_UPLOAD_MAX_BYTES, type ProfileQualification } from "@/features/profile";

/** What the form collects: the file, its name and the year it was issued, for the education record it belongs to. */
export interface CertificateUpload {
  recordId: string;
  file: File;
  title: string;
  /** Four digits, or "" when it is left out. */
  issueYear: string;
}

interface UploadCertificateModalProps {
  isOpen: boolean;
  /** The education record the form opens on (a record's Edit); left out, the user picks one. */
  recordId?: string | null;
  /** The education records of the profile shown: a certificate belongs to one of them. */
  records: ProfileQualification[];
  /** Per education record id, its certificates still waiting for verification (GET /profile/certificates): they count towards the limit. */
  waitingByRecord?: Record<string, number>;
  /** Names an education level code. */
  levelName: (code?: string | null) => string;
  onClose: () => void;
  /** Uploads the file and sends the change request; a refusal is shown in the form with the backend's message. */
  onSubmit: (upload: CertificateUpload) => Promise<void>;
}

const FORM_ID = "upload-certificate-form";
/** The file types POST /profile/uploads takes for a certificate. */
const ACCEPTED_TYPES = ["application/pdf", "image/jpeg", "image/png"];
const MAX_MB = PROFILE_UPLOAD_MAX_BYTES / (1024 * 1024);
/** The earliest issue year the form takes. */
const FIRST_ISSUE_YEAR = 1950;

// "Add Education Details": upload a certificate to one of the user's education records. The file is stored first (POST /profile/uploads), then
// a change request (section "Certificates") names it; it is on the profile only after it is approved.
export function UploadCertificateModal({ isOpen, recordId: openOn = null, records, waitingByRecord = {}, levelName, onClose, onSubmit }: UploadCertificateModalProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  /** The certificates a record holds plus those waiting for verification: each takes one of its places. */
  const heldBy = (record: ProfileQualification) => (record.certificates ?? []).length + (waitingByRecord[record.id] ?? 0);
  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);
  const [recordId, setRecordId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [issueYear, setIssueYear] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [saving, setSaving] = useState(false);

  // Each opening starts empty: on the record it was opened for, else on the only record when there is just one.
  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen);
    if (isOpen) {
      setRecordId(openOn && records.some((r) => r.id === openOn) ? openOn : records.length === 1 ? records[0].id : "");
      setFile(null);
      setTitle("");
      setIssueYear("");
      setError(null);
    }
  }

  const pickFile = (candidate: File | undefined) => {
    if (!candidate) return;
    if (!ACCEPTED_TYPES.includes(candidate.type)) return setError("Only PDF, JPG or PNG files are supported.");
    if (candidate.size > PROFILE_UPLOAD_MAX_BYTES) return setError(`File must be ${MAX_MB} MB or smaller.`);
    setError(null);
    setFile(candidate);
  };

  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    pickFile(e.target.files?.[0]);
    e.target.value = "";
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    pickFile(e.dataTransfer.files?.[0]);
  };

  const close = () => {
    if (saving) return;
    setError(null);
    onClose();
  };

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (saving) return;
    const record = records.find((r) => r.id === recordId);
    if (!record) return setError("Choose the education record the certificate belongs to.");
    if (heldBy(record) >= MAX_CERTIFICATES_PER_RECORD) {
      const waiting = waitingByRecord[record.id] ?? 0;
      return setError(
        waiting
          ? `This education record already has ${MAX_CERTIFICATES_PER_RECORD} certificates, ${waiting} of them waiting for verification. Another can be added once one is rejected or removed.`
          : `This education record already holds ${MAX_CERTIFICATES_PER_RECORD} certificates. Remove one first.`,
      );
    }
    if (!file) return setError("Choose a certificate file to upload.");
    if (!title.trim()) return setError("Enter the certificate name.");
    const year = issueYear.trim();
    if (year && (!/^\d{4}$/.test(year) || Number(year) < FIRST_ISSUE_YEAR || Number(year) > new Date().getFullYear())) {
      return setError(`Enter the issue year as four digits, between ${FIRST_ISSUE_YEAR} and this year.`);
    }
    setError(null);
    setSaving(true);
    try {
      await onSubmit({ recordId, file, title: title.trim(), issueYear: year });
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
      title="Add Education Details"
      subtitle="Add a certificate to an education record"
      size="lg"
      bodyClassName="px-4 py-4 sm:px-6"
      footer={
        <>
          <Button type="button" variant="outline" onClick={close} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form={FORM_ID} variant="brand" className="gap-2" disabled={saving}>
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12" />
            </svg>
            {saving ? "Uploading…" : "Upload & submit for verification"}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} className="flex flex-col gap-4" onSubmit={submit}>
        {error && <Banner tone="error">{error}</Banner>}

        <FormField label="Education record" htmlFor="cert-record" required hint={`Up to ${MAX_CERTIFICATES_PER_RECORD} certificates per record.`}>
          <Select
            id="cert-record"
            className="h-10"
            value={recordId}
            onChange={(e) => {
              setRecordId(e.target.value);
              setError(null);
            }}
          >
            <option value="">Select the education record</option>
            {records.map((r) => (
              <option key={r.id} value={r.id}>
                {levelName(r.education_level) || "Education record"}
                {r.passout_year ? ` · passed ${r.passout_year}` : ""} · {heldBy(r)} of {MAX_CERTIFICATES_PER_RECORD}
              </option>
            ))}
          </Select>
        </FormField>

        {/* File */}
        <div className="flex flex-col gap-2">
          <p className="text-[14px] font-medium text-ink">
            Certificate file <span className="text-danger">*</span>
          </p>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => inputRef.current?.click()}
            className={cn(
              "flex cursor-pointer flex-col items-center rounded-lg border-2 border-dashed bg-surface-alt px-4 py-6 text-center transition-colors hover:border-brand-green/50",
              isDragging ? "border-brand-green bg-brand-tint" : "border-gray-300",
            )}
          >
            <svg className="h-5 w-5 text-muted" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" />
            </svg>
            <p className="mt-2.5 text-[13.5px] font-semibold text-ink">{file ? "Choose a different file from your computer" : "Choose a file from your computer"}</p>
            <p className="mt-1 text-[12.5px] text-muted">PDF, JPG, PNG · max {MAX_MB} MB</p>
          </div>

          {file && (
            <div className="flex items-center gap-3 rounded-lg border border-brand-border bg-brand-mint px-3.5 py-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-white text-brand-green">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
                  <path d="M14 2v6h6" />
                </svg>
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13.5px] font-semibold text-ink">{file.name}</p>
                <p className="mt-0.5 text-[12.5px] text-ink-soft">{formatFileSize(file.size)} · selected from this computer</p>
              </div>
              <RowAction tone="danger" icon="remove" onClick={() => setFile(null)}>
                Remove
              </RowAction>
            </div>
          )}

          <input ref={inputRef} type="file" accept="application/pdf,image/jpeg,image/png" className="hidden" onChange={handleInputChange} />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Certificate name" htmlFor="cert-name" required>
            <Input
              id="cert-name"
              className="h-10"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setError(null);
              }}
              placeholder="e.g. Diploma in Plant Science"
            />
          </FormField>
          <FormField label="Issue year" htmlFor="cert-year">
            <Input
              id="cert-year"
              inputMode="numeric"
              maxLength={4}
              className="h-10"
              value={issueYear}
              onChange={(e) => {
                setIssueYear(e.target.value);
                setError(null);
              }}
              placeholder="e.g. 2018"
            />
          </FormField>
        </div>

        <Banner tone="warning">The certificate is sent for verification. It shows as &ldquo;Pending verification&rdquo; until it is approved.</Banner>
      </form>
    </Modal>
  );
}
