"use client";

import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { FormField } from "@/components/ui/FormField";
import { Textarea } from "@/components/ui/Textarea";
import { cn } from "@/lib/utils";
import { MIN_NOTE } from "./approvals";

interface ReviewDecisionModalProps {
  /** Ids under review; null keeps the dialog closed. */
  reviewIds: string[] | null;
  reason: string;
  reasonError: boolean;
  onReasonChange: (value: string) => void;
  onClose: () => void;
  /** Rejects the requests under review with the reason. */
  onSubmit: () => void;
}

// Reject: the reason is mandatory and is kept on the request as a remark (its audit trail).
export function ReviewDecisionModal({ reviewIds, reason, reasonError, onReasonChange, onClose, onSubmit }: ReviewDecisionModalProps) {
  return (
    <Modal
      isOpen={reviewIds !== null}
      onClose={onClose}
      title="Record Review Decision"
      bodyClassName="px-4 py-4 sm:px-6"
      footer={
        <>
          <Button variant="outline" onClick={onClose} className="sm:mr-auto">
            Cancel
          </Button>
          <Button variant="danger" onClick={onSubmit}>
            Reject
          </Button>
        </>
      }
    >
      <p className="text-[13.5px] leading-relaxed text-muted">
        Reject {reviewIds && reviewIds.length > 1 ? `these ${reviewIds.length} requests` : "this request"}. The reason is kept on {reviewIds && reviewIds.length > 1 ? "each request" : "the request"} as a remark.
      </p>
      <FormField
        label="Reason"
        htmlFor="review-reason"
        required
        hint={`At least ${MIN_NOTE} characters.`}
        hintTone={reasonError || (reason.trim().length > 0 && reason.trim().length < MIN_NOTE) ? "error" : "muted"}
        className="mt-4 [&>label]:text-[13px] [&>label]:text-slate-600"
      >
        <Textarea
          id="review-reason"
          rows={3}
          value={reason}
          onChange={(e) => onReasonChange(e.target.value)}
          placeholder="e.g. The phone number does not match the SIM registration."
          className={cn("border-zinc-200", reasonError && "border-danger")}
        />
      </FormField>
    </Modal>
  );
}
