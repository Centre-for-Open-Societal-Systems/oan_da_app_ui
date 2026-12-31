"use client";

import { useRef, useState, type DragEvent } from "react";
import { cn } from "@/lib/utils";
import { EVIDENCE_TYPES_LABEL, MAX_EVIDENCE_FILES, MAX_EVIDENCE_SIZE_LABEL } from "../evidence";
import { ACCEPT_ATTR, FileIcon, formatFileSize, pickEvidence } from "./UploadEvidenceModal";

interface GrievanceAttachmentsProps {
  files: File[];
  onChange: (files: File[]) => void;
  disabled?: boolean;
  /** Files this box may hold (10 less the voice recording, if any). */
  limit?: number;
}

/**
 * The raise form's attachments, as on the Grievance Service's own form: photos, voice recordings (MP3) or documents,
 * picked by click or drag and drop and sent with the grievance (POST /grievances multipart). JPG, PNG, PDF, MP3;
 * 10 MB each, 10 a grievance.
 */
export function GrievanceAttachments({ files, onChange, disabled, limit = MAX_EVIDENCE_FILES }: GrievanceAttachmentsProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const full = files.length >= limit;
  const locked = disabled || full;

  const add = (list: FileList | null) => {
    if (!list?.length) return;
    const { added, skipped: why } = pickEvidence(files, Array.from(list), limit);
    setSkipped(why);
    if (added.length) onChange([...files, ...added]);
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (!locked) add(e.dataTransfer.files);
  };

  return (
    <div className="flex flex-col gap-2">
      <p className="text-[14px] font-medium text-ink">Attachments</p>
      <div
        role="button"
        tabIndex={locked ? -1 : 0}
        aria-disabled={locked}
        aria-label="Browse or drop photos, voice recordings or documents"
        onClick={() => !locked && inputRef.current?.click()}
        onKeyDown={(e) => {
          if (!locked && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          if (!locked) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          "flex flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors focus:outline-none focus-visible:border-brand-green",
          locked
            ? "cursor-not-allowed border-line bg-surface opacity-60"
            : dragging
              ? "cursor-pointer border-brand-green bg-brand-wash"
              : "cursor-pointer border-line bg-surface-alt hover:border-brand-green/50 hover:bg-brand-wash/50",
        )}
      >
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-brand-tint text-brand-green">
          <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M22 19a2 2 0 01-2 2H4a2 2 0 01-2-2V5a2 2 0 012-2h5l2 3h9a2 2 0 012 2z" />
          </svg>
        </span>
        <span className="text-[14px] font-semibold text-ink">{full ? "Attachment limit reached" : "Attach photos, voice recordings, or documents"}</span>
        <span className="text-[12.5px] text-muted">Max {MAX_EVIDENCE_SIZE_LABEL} · {EVIDENCE_TYPES_LABEL} · Up to {MAX_EVIDENCE_FILES} files</span>
        {!full && <span className="mt-1 rounded-lg border border-brand-border bg-brand-wash px-4 py-1.5 text-[13px] font-semibold text-brand-green">+ Browse Files</span>}
        <input ref={inputRef} type="file" multiple accept={ACCEPT_ATTR} className="hidden" onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
      </div>
      {skipped.length > 0 && (
        <ul className="flex flex-col gap-0.5 text-[12.5px] text-danger">
          {skipped.map((s) => <li key={s}>{s}</li>)}
        </ul>
      )}
      {files.length > 0 && (
        <ul className="flex flex-col gap-2">
          {files.map((f) => (
            <li key={`${f.name}-${f.size}`} className="flex items-center gap-3 rounded-xl border border-brand-border bg-brand-wash px-3 py-2.5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-brand-border-soft bg-white text-brand-green">
                <FileIcon name={f.name} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13.5px] font-semibold text-ink" title={f.name}>{f.name}</p>
                <p className="text-[12px] text-muted">{formatFileSize(f.size)}</p>
              </div>
              <button
                type="button"
                disabled={disabled}
                onClick={() => { onChange(files.filter((p) => p !== f)); setSkipped([]); }}
                className="shrink-0 rounded-md px-2 py-1 text-[13px] font-semibold text-danger transition-colors hover:bg-danger-wash disabled:opacity-50"
                aria-label={`Remove ${f.name}`}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
