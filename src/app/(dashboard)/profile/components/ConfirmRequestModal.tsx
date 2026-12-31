"use client";

import { useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { describeChangeRequestError, useEditsNeedApproval } from "@/features/profile";

interface Props {
  /** What is being removed; null keeps the dialog closed. */
  subject: { title: string; message: string } | null;
  onClose: () => void;
  /** Sends the change request; a refusal is shown in the dialog with the backend's message. */
  onConfirm: () => Promise<void>;
}

// Confirms a removal from the profile (a family member, an education record, a certificate). Nothing is removed at
// once: confirming sends a change request, which waits for approval.
export function ConfirmRequestModal({ subject, onClose, onConfirm }: Props) {
  const needsApproval = useEditsNeedApproval();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    if (saving) return;
    setError(null);
    onClose();
  };

  const confirm = async () => {
    setSaving(true);
    setError(null);
    try {
      await onConfirm();
      onClose();
    } catch (err) {
      setError(describeChangeRequestError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={subject !== null}
      onClose={close}
      title={subject?.title ?? ""}
      bodyClassName="px-4 py-4 sm:px-6"
      footer={
        <>
          <Button type="button" variant="outline" onClick={close} disabled={saving}>
            Cancel
          </Button>
          <Button type="button" variant="danger" onClick={() => void confirm()} disabled={saving}>
            {needsApproval ? (saving ? "Sending…" : "Send removal request") : saving ? "Removing…" : "Remove"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {error && <Banner tone="error">{error}</Banner>}
        <p className="text-[13.5px] leading-relaxed text-ink-soft">{subject?.message}</p>
        {needsApproval && <p className="text-[12.5px] text-muted">This sends a request for approval. The profile changes only after it is approved.</p>}
      </div>
    </Modal>
  );
}
