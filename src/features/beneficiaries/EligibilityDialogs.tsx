"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { useDocumentViewer } from "@/components/ui/DocumentViewer";
import { Modal } from "@/components/ui/Modal";
import type { Farmer } from "@/features/farmers";
import { criteriaOf, fetchCriteriaDocument, hasEligibility, type ApiSegment } from "./api";

/**
 * Opens a package's criteria document on the page; shows nothing for a package without one. The link is short-lived,
 * so it is asked for on every click. `onOpened` is called each time the document has been shown.
 */
export function CriteriaDocumentLink({ segment, className, onOpened }: { segment: Pick<ApiSegment, "name" | "criteria_document_name">; className?: string; onOpened?: () => void }) {
  const { showLink, viewer } = useDocumentViewer();
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileName = segment.criteria_document_name;
  if (!fileName) return null;

  const open = async () => {
    setOpening(true);
    setError(null);
    try {
      showLink(await fetchCriteriaDocument(segment.name), fileName);
      onOpened?.();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Could not open the document. Try again.");
    } finally {
      setOpening(false);
    }
  };

  return (
    <div className={className}>
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13.5px]">
        <button type="button" onClick={() => void open()} disabled={opening} className="font-semibold text-brand-green hover:underline disabled:opacity-60">
          {opening ? "Opening…" : "View document"}
        </button>
        <span className="min-w-0 break-all text-muted">{fileName}</span>
      </p>
      {error && <p className="mt-1 text-[12.5px] text-danger">{error}</p>}
      {viewer}
    </div>
  );
}

/** A package's eligibility criteria (with its document, given `segment`), or the ones confirmed for one Model Farmer, to read only. */
export function CriteriaDialog({ title, subtitle, criteria, emptyText, segment, onClose }: { title: string; subtitle: string; criteria: string[]; emptyText: string; segment?: Pick<ApiSegment, "name" | "criteria_document_name">; onClose: () => void }) {
  return (
    <Modal isOpen onClose={onClose} title={title} subtitle={subtitle} footer={<Button variant="outline" onClick={onClose}>Close</Button>}>
      {criteria.length === 0 ? (
        <p className="text-[14px] text-muted">{segment?.criteria_document_name ? "The eligibility criteria of this package are in its document." : emptyText}</p>
      ) : (
        <ul className="flex list-disc flex-col gap-2 pl-5 text-[14px] text-ink">
          {criteria.map((c) => <li key={c} className="break-words">{c}</li>)}
        </ul>
      )}
      {segment && <CriteriaDocumentLink segment={segment} className="mt-3" />}
    </Modal>
  );
}

/** The one confirmation ticked for a farmer when the package's criteria are a document. */
const DOCUMENT_CONFIRMATION = "I have read the document and this farmer meets the eligibility criteria in it.";

/**
 * The checklist shown before farmers are added to a package, one farmer at a time. A farmer is confirmed once every
 * criterion is ticked, or left out with "Not eligible". For a package whose criteria are a document there is one
 * confirmation to tick, and it can be ticked only after the document has been opened here. `onDone` gets the confirmed farmers after the last one; with
 * none confirmed there is nothing to add and the dialog closes. Mount it when it opens, so it starts afresh.
 */
export function EligibilityChecklist({ farmers, segment, saving, onClose, onDone }: { farmers: Farmer[]; segment: ApiSegment; saving: boolean; onClose: () => void; onDone: (confirmed: Farmer[]) => void }) {
  const written = criteriaOf(segment.eligibility_criteria);
  const byDocument = written.length === 0 && Boolean(segment.criteria_document_name);
  const criteria = byDocument ? [DOCUMENT_CONFIRMATION] : written;
  // The document has been opened in this dialog: it is read once, then each farmer is confirmed against it.
  const [documentOpened, setDocumentOpened] = useState(false);
  const [index, setIndex] = useState(0);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set());
  const [confirmed, setConfirmed] = useState<Farmer[]>([]);
  const farmer = farmers[index];
  const isLast = index === farmers.length - 1;

  const decide = (eligible: boolean) => {
    const next = eligible ? [...confirmed, farmer] : confirmed;
    if (!isLast) {
      setConfirmed(next);
      setTicked(new Set());
      setIndex(index + 1);
    } else if (next.length > 0) onDone(next);
    else onClose();
  };

  const toggle = (criterion: string) =>
    setTicked((prev) => {
      const next = new Set(prev);
      if (!next.delete(criterion)) next.add(criterion);
      return next;
    });

  return (
    <Modal
      isOpen
      onClose={() => !saving && onClose()}
      title="Confirm eligibility"
      subtitle={`${segment.title || segment.name} · Farmer ${index + 1} of ${farmers.length}`}
      footer={
        <>
          <Button variant="outline" onClick={() => decide(false)} disabled={saving}>Not eligible</Button>
          <Button variant="brand" onClick={() => decide(true)} disabled={saving || !hasEligibility(segment) || !criteria.every((c) => ticked.has(c))}>
            {saving ? "Adding…" : isLast ? "Confirm and add" : "Confirm and next"}
          </Button>
        </>
      }
    >
      <p className="text-[15px] font-semibold text-ink">{farmer.name}</p>
      <p className="text-[13px] text-muted">{farmer.regId ?? farmer.id}</p>
      {byDocument && (
        <div className="mt-4 rounded-lg border border-line bg-surface-alt px-3 py-2.5">
          <p className="text-[13.5px] text-ink">The eligibility criteria of this package are in its document. Open and read it before you confirm.</p>
          <CriteriaDocumentLink segment={segment} className="mt-1.5" onOpened={() => setDocumentOpened(true)} />
        </div>
      )}
      <fieldset className="mt-4 flex flex-col gap-3" disabled={saving || (byDocument && !documentOpened)}>
        <legend className="mb-3 text-[14px] text-ink">{byDocument ? (documentOpened ? "Confirm for this farmer:" : "Open the document to confirm.") : "Tick each criterion this farmer meets:"}</legend>
        {criteria.map((c) => (
          <label key={c} className={`flex items-start gap-2.5 text-[14px] text-ink ${byDocument && !documentOpened ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}>
            <Checkbox checked={ticked.has(c)} disabled={byDocument && !documentOpened} onChange={() => toggle(c)} />
            <span className="min-w-0 flex-1 break-words">{c}</span>
          </label>
        ))}
      </fieldset>
    </Modal>
  );
}
