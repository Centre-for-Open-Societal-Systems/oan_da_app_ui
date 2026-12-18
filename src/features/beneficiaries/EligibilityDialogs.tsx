"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { Modal } from "@/components/ui/Modal";
import type { Farmer } from "@/features/farmers";
import { criteriaOf, type ApiSegment } from "./api";

/** A package's eligibility criteria, or the ones confirmed for one Model Farmer, to read only. */
export function CriteriaDialog({ title, subtitle, criteria, emptyText, onClose }: { title: string; subtitle: string; criteria: string[]; emptyText: string; onClose: () => void }) {
  return (
    <Modal isOpen onClose={onClose} title={title} subtitle={subtitle} footer={<Button variant="outline" onClick={onClose}>Close</Button>}>
      {criteria.length === 0 ? (
        <p className="text-[14px] text-muted">{emptyText}</p>
      ) : (
        <ul className="flex list-disc flex-col gap-2 pl-5 text-[14px] text-ink">
          {criteria.map((c) => <li key={c} className="break-words">{c}</li>)}
        </ul>
      )}
    </Modal>
  );
}

/**
 * The checklist shown before farmers are added to a package, one farmer at a time. A farmer is confirmed once every
 * criterion is ticked, or left out with "Not eligible". `onDone` gets the confirmed farmers after the last one; with
 * none confirmed there is nothing to add and the dialog closes. Mount it when it opens, so it starts afresh.
 */
export function EligibilityChecklist({ farmers, segment, saving, onClose, onDone }: { farmers: Farmer[]; segment: ApiSegment; saving: boolean; onClose: () => void; onDone: (confirmed: Farmer[]) => void }) {
  const criteria = criteriaOf(segment.eligibility_criteria);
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
          <Button variant="brand" onClick={() => decide(true)} disabled={saving || !criteria.every((c) => ticked.has(c))}>
            {saving ? "Adding…" : isLast ? "Confirm and add" : "Confirm and next"}
          </Button>
        </>
      }
    >
      <p className="text-[15px] font-semibold text-ink">{farmer.name}</p>
      <p className="text-[13px] text-muted">{farmer.regId ?? farmer.id}</p>
      <fieldset className="mt-4 flex flex-col gap-3" disabled={saving}>
        <legend className="mb-3 text-[14px] text-ink">Tick each criterion this farmer meets:</legend>
        {criteria.map((c) => (
          <label key={c} className="flex cursor-pointer items-start gap-2.5 text-[14px] text-ink">
            <Checkbox checked={ticked.has(c)} onChange={() => toggle(c)} />
            <span className="min-w-0 flex-1 break-words">{c}</span>
          </label>
        ))}
      </fieldset>
    </Modal>
  );
}
