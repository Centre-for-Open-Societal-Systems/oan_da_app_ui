import { useState, type FormEvent } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { Banner } from "@/components/ui/Banner";
import { DatePicker } from "@/components/ui/DatePicker";
import { CODE_ATTRIBUTES, CodeSelect } from "@/features/codes";
import { describeChangeRequestError, type FamilyMemberInput, type ProfileFamilyMember, useEditsNeedApproval } from "@/features/profile";

interface AddDependentModalProps {
  isOpen: boolean;
  /** The member being edited; left out to add a new one. */
  member?: ProfileFamilyMember | null;
  onClose: () => void;
  /** Sends the change request; a refusal is shown in the form with the backend's message. */
  onSubmit: (member: FamilyMemberInput) => Promise<void>;
}

const FORM_ID = "add-dependent-form";

// Add or edit a family member. The form sends a change request (section "Family members"); the member is on the
// profile only after it is approved.
export function AddDependentModal({ isOpen, member = null, onClose, onSubmit }: AddDependentModalProps) {
  const needsApproval = useEditsNeedApproval();
  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);
  const [name, setName] = useState("");
  const [relationship, setRelationship] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Each opening starts from the member being edited, or empty for a new one.
  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen);
    if (isOpen) {
      setName(member?.name ?? "");
      setRelationship(member?.relationship ?? "");
      setDateOfBirth(member?.date_of_birth ?? "");
      setError(null);
    }
  }

  const handleClose = () => {
    if (saving) return;
    setError(null);
    onClose();
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (saving) return;
    if (!name.trim()) return setError("Please enter the full name.");
    if (!relationship) return setError("Please select the relationship.");
    if (!dateOfBirth) return setError("Please choose the date of birth.");
    if (member && name.trim() === (member.name ?? "") && relationship === (member.relationship ?? "") && dateOfBirth === (member.date_of_birth ?? "")) {
      return setError("Change at least one detail before submitting.");
    }
    setError(null);
    setSaving(true);
    try {
      await onSubmit({ name: name.trim(), relationship, date_of_birth: dateOfBirth });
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
      onClose={handleClose}
      title={member ? "Edit Family Member" : "Add Family Member"}
      bodyClassName="px-4 py-4 sm:px-6"
      footer={
        <>
          <Button type="button" variant="outline" onClick={handleClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form={FORM_ID} variant="brand" disabled={saving}>
            {needsApproval ? (saving ? "Sending…" : "Submit for approval") : saving ? "Saving…" : "Save"}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} className="flex flex-col gap-4" onSubmit={handleSubmit}>
        {error && <Banner tone="error">{error}</Banner>}

        <FormField label="Full name" htmlFor="dep-name" required>
          <Input
            id="dep-name"
            name="name"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (error) setError(null);
            }}
            className="h-10"
            placeholder="e.g. Hana Alemu"
            required
            autoFocus
          />
        </FormField>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Relationship" htmlFor="dep-relationship" required>
            <CodeSelect
              attribute={CODE_ATTRIBUTES.relationship}
              label="Relationship"
              id="dep-relationship"
              name="relationship"
              className="h-10"
              value={relationship}
              onChange={(code) => {
                setRelationship(code);
                if (error) setError(null);
              }}
              required
            />
          </FormField>
          <FormField label="Date of birth" htmlFor="dep-dob" required>
            <DatePicker
              id="dep-dob"
              name="dateOfBirth"
              value={dateOfBirth}
              onChange={(d) => {
                setDateOfBirth(d);
                if (error) setError(null);
              }}
              placeholder="Select date of birth"
              maxDate={new Date().toISOString().split("T")[0]}
              minDate="1920-01-01"
              className="h-10 w-full"
              required
            />
          </FormField>
        </div>

        {needsApproval && <Banner tone="warning">This is sent as a request for approval. The profile shows the change once it is approved.</Banner>}
      </form>
    </Modal>
  );
}
