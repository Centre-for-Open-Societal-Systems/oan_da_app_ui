"use client";

import { useEffect, useState } from "react";
import { Spinner } from "@/components/ui/Spinner";
import { fetchGrievanceEvidenceFile, isEvidenceViewable, isVoiceAttachment, listGrievanceEvidence, type GrievanceAttachment } from "../evidence";

type Voice = { attachment: GrievanceAttachment; url: string | null; note: string | null };

const MicIcon = () => (
  <svg className="h-3.5 w-3.5 text-brand-green" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="9" y="2" width="6" height="12" rx="3" />
    <path d="M5 10a7 7 0 0014 0M12 17v5" />
  </svg>
);

/**
 * The grievance's voice recordings, played under its description as on the Grievance Service's own case view. Each MP3
 * is read from GET /grievances/{ticket}/attachments/{attachment}/view (e.g. GR-ATT-000452/view, the raw audio); one
 * still being scanned, or that failed the scan, is listed without a player.
 */
export function GrievanceVoiceNotes({ ticketId }: { ticketId: string }) {
  const [voices, setVoices] = useState<{ ticketId: string; items: Voice[] } | null>(null);

  useEffect(() => {
    let live = true;
    const urls: string[] = [];
    void (async () => {
      const audio = (await listGrievanceEvidence(ticketId).catch(() => [])).filter(isVoiceAttachment);
      const items = await Promise.all(
        audio.map(async (attachment): Promise<Voice> => {
          if (!isEvidenceViewable(attachment)) {
            return { attachment, url: null, note: attachment.scan_status === "Infected" ? "Failed the virus scan and cannot be played." : "Being scanned for viruses. Open the grievance again in a moment." };
          }
          try {
            const file = await fetchGrievanceEvidenceFile(ticketId, attachment.attachment_id);
            // Closed while it loaded: no URL is made, so none is left unreleased.
            if (!live) return { attachment, url: null, note: null };
            const url = URL.createObjectURL(file);
            urls.push(url);
            return { attachment, url, note: null };
          } catch (err) {
            return { attachment, url: null, note: err instanceof Error ? err.message : "Could not load the recording." };
          }
        }),
      );
      if (live) setVoices({ ticketId, items });
    })();
    return () => {
      live = false;
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [ticketId]);

  const current = voices?.ticketId === ticketId ? voices : null;
  if (current && current.items.length === 0) return null;

  return (
    <div className="mt-3 flex flex-col gap-3 border-t border-line pt-3">
      {!current ? (
        <p className="flex items-center gap-2 text-[12.5px] text-muted"><Spinner className="h-3.5 w-3.5" /> Loading voice recording…</p>
      ) : (
        current.items.map((v) => (
          <div key={v.attachment.attachment_id} className="flex flex-col gap-1.5">
            <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-slate-600"><MicIcon /> Voice recording</p>
            {v.url ? (
              <audio controls preload="metadata" src={v.url} className="h-10 w-full max-w-[320px]" aria-label={`Voice recording ${v.attachment.file_name}`} />
            ) : (
              <p className="text-[12.5px] text-muted">{v.note}</p>
            )}
          </div>
        ))
      )}
    </div>
  );
}
