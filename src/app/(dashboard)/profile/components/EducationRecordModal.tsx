"use client";

import { useState, type FormEvent } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { CODE_ATTRIBUTES, CodeSelect } from "@/features/codes";
import { describeChangeRequestError, type EducationRecordInput, type ProfileQualification } from "@/features/profile";

/** The earliest passout year the registry form takes (backend profile_lists.PASSOUT_FIRST_YEAR). */
const PASSOUT_FIRST_YEAR = 1950;
const FORM_ID = "education-record-form";

interface Props {
  isOpen: boolean;
  /** The record being edited; left out to add a new one. */
  record?: ProfileQualification | null;
  onClose: () => void;
  /** Sends the change request; a refusal is shown in the form with the backend's message. */
  onSubmit: (record: EducationRecordInput) => Promise<void>;
}

// Add or edit an education record: its level (a DA_EDUCATION_LEVEL code) and passout year. The form sends a change
// request (section "Education records"); the record is on the profile only after it is approved.
export function EducationRecordModal({ isOpen, record = null, onClose, onSubmit }: Props) {
  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);
  const [level, setLevel] = useState("");
  const [year, setYear] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Each opening starts from the record being edited, or empty for a new one.
  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen);
    if (isOpen) {
      setLevel(record?.education_level ?? "");
      setYear(record?.passout_year ? String(record.passout_year) : "");
      setError(null);
    }
  }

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
    if (record && level === (record.education_level ?? "") && passoutYear === Number(record.passout_year)) return setError("Change at least one detail before submitting.");
    setError(null);
    setSaving(true);
    try {
      await onSubmit({ education_level: level, passout_year: passoutYear });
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
      title={record ? "Edit Education Record" : "Add Education Record"}
      bodyClassName="px-4 py-4 sm:px-6"
      footer={
        <>
          <Button type="button" variant="outline" onClick={close} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form={FORM_ID} variant="brand" disabled={saving}>
            {saving ? "Sending…" : "Submit for approval"}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} className="flex flex-col gap-4" onSubmit={submit}>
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
                setYear(e.target.value);
                setError(null);
              }}
              placeholder="e.g. 2015"
              required
            />
          </FormField>
        </div>
        <Banner tone="warning">This is sent as a request for approval. The profile shows the change once it is approved.</Banner>
      </form>
    </Modal>
  );
}
