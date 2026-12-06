"use client";

import { useEffect, useState } from "react";
import { RowAction } from "@/components/ui/RowAction";
import { listFarmerVisitDocuments, openFarmerVisitDocument, type FarmerVisitDocument } from "@/features/farmers";
import { SectionCard } from "./SectionCard";

const capturedOn = (iso: string | null) =>
  iso ? new Date(iso.replace(" ", "T")).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "—";

const isAudio = (name: string) => /\.(mp3|m4a|wav|ogg)$/i.test(name);

type Loaded = { farmer: string; docs: FarmerVisitDocument[]; error: string | null };

/**
 * The farmer's visit documents: everything attached to any of the farmer's visits (Log Visit Outcome and visit
 * evidence), newest first, from GET /farmers/{farmer_id}/attachments. View opens one inline.
 */
export function DocumentsSection({ farmerCode, limit }: { farmerCode: string; limit?: number }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    listFarmerVisitDocuments(farmerCode).then(
      (docs) => live && setLoaded({ farmer: farmerCode, docs, error: null }),
      (err: unknown) => live && setLoaded({ farmer: farmerCode, docs: [], error: err instanceof Error ? err.message : "Could not load the documents." }),
    );
    return () => {
      live = false;
    };
  }, [farmerCode]);

  const current = loaded?.farmer === farmerCode ? loaded : null;
  const docs = limit ? (current?.docs ?? []).slice(0, limit) : (current?.docs ?? []);

  const view = async (doc: FarmerVisitDocument) => {
    setOpenError(null);
    setOpening(doc.id);
    // Opened during the click so the browser does not block it; filled in once the file arrives.
    const tab = window.open("", "_blank");
    try {
      await openFarmerVisitDocument(farmerCode, doc, tab);
    } catch (err) {
      setOpenError(err instanceof Error ? err.message : "Could not open the document.");
    } finally {
      setOpening(null);
    }
  };

  return (
    <SectionCard title="Documents" description="Documents attached to this farmer's visits" bodyClassName="p-0">
      {openError && <p className="border-b border-line px-4 py-2.5 text-[13px] text-danger">{openError}</p>}
      {!current ? (
        <p className="px-4 py-8 text-center text-[13.5px] text-muted">Loading documents…</p>
      ) : current.error ? (
        <p className="px-4 py-8 text-center text-[13.5px] text-danger">{current.error}</p>
      ) : docs.length === 0 ? (
        <p className="px-4 py-8 text-center text-[13.5px] text-muted">No documents</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-[13.5px]">
            <thead className="bg-surface-alt text-[12.5px] font-semibold text-muted">
              <tr>
                <th className="px-4 py-2.5">Document</th>
                <th className="px-4 py-2.5">Visit</th>
                <th className="px-4 py-2.5">Captured on</th>
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {docs.map((d) => (
                <tr key={d.id} className="border-t border-line">
                  <td className="px-4 py-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-brand-border-soft bg-brand-wash text-brand-green">
                        <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          {isAudio(d.name) ? <><path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" /></> : <><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" /><path d="M14 2v6h6" /></>}
                        </svg>
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-ink" title={d.name}>{d.name || d.id}</p>
                        <p className="text-[12px] text-muted">{d.kind}</p>
                      </div>
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 font-medium text-ink">{d.visit_id}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-ink-soft">{capturedOn(d.captured_at)}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    <RowAction icon="view" onClick={() => void view(d)}>
                      {opening === d.id ? "Opening…" : "View"}
                    </RowAction>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </SectionCard>
  );
}
