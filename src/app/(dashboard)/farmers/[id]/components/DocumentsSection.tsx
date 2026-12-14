"use client";

import { useEffect, useMemo, useState } from "react";
import { RowAction } from "@/components/ui/RowAction";
import { SegmentTabs } from "@/components/ui/SegmentTabs";
import { useDocumentViewer } from "@/components/ui/DocumentViewer";
import {
  fetchFarmerGrievanceDocument,
  fetchFarmerVisitDocument,
  isGrievanceDocumentReady,
  listFarmerGrievanceDocuments,
  listFarmerVisitDocuments,
  type GrievanceDocumentsPage,
} from "@/features/farmers";
import { SectionCard } from "./SectionCard";

const capturedOn = (iso: string | null) =>
  iso ? new Date(iso.replace(" ", "T")).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "—";

const isAudio = (name: string) => /\.(mp3|m4a|wav|ogg)$/i.test(name);

type Source = "Visit" | "Grievance";
type DocTab = "all" | "visit" | "grievance";

/** One document of either source, in the shape the table shows. */
interface DocRow {
  key: string;
  source: Source;
  name: string;
  /** Crop / Livestock … for a visit file; Receipt / Photo … for a grievance file. */
  kind: string;
  /** The visit id or the grievance ticket number. */
  reference: string;
  at: string | null;
  /** Why View is off (a grievance file waiting for its virus scan); null when it can be opened. */
  blocked: string | null;
  /** Reads the file for the viewer. */
  load: () => Promise<{ blob: Blob; name: string }>;
}

/** One source's result: the rows, or the error that source gave. */
type Part = { rows: DocRow[]; error: string | null };
type Loaded = { farmer: string; visit: Part; grievance: Part };

const errorText = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

const scanNote = (status: string | null | undefined) => (status ? `Virus scan: ${status}` : "Virus scan pending");

function grievanceRows(farmerCode: string, page: GrievanceDocumentsPage): DocRow[] {
  return page.items.map((d) => ({
    key: `g:${d.attachment}`,
    source: "Grievance",
    name: d.file_name || d.attachment,
    kind: d.document_type || "Grievance document",
    reference: d.ticket_number || "—",
    at: d.uploaded_on ?? null,
    blocked: isGrievanceDocumentReady(d) ? null : scanNote(d.scan_status),
    load: () => fetchFarmerGrievanceDocument(farmerCode, d, page),
  }));
}

/** Newest first; rows without a time go last. */
const byNewest = (a: DocRow, b: DocRow) => (b.at ?? "").localeCompare(a.at ?? "");

/**
 * The farmer's documents, from two sources:
 * - Visit: everything attached to the farmer's visits (Log Visit Outcome and visit evidence), GET /farmers/{id}/attachments.
 * - Grievance: every file on the farmer's grievances, GET /farmers/{id}/documents (opens once its virus scan is Clean).
 * Tabs All / Visit / Grievance; with `limit` (the Overview card) it shows the newest of all, without tabs.
 */
export function DocumentsSection({ farmerCode, limit }: { farmerCode: string; limit?: number }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [tab, setTab] = useState<DocTab>("all");
  const [opening, setOpening] = useState<string | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const { showFile, viewer } = useDocumentViewer();

  useEffect(() => {
    let live = true;
    const visit: Promise<Part> = listFarmerVisitDocuments(farmerCode).then(
      (docs) => ({
        rows: docs.map((d) => ({
          key: `v:${d.id}`,
          source: "Visit" as const,
          name: d.name || d.id,
          kind: d.kind,
          reference: d.visit_id,
          at: d.captured_at,
          blocked: null,
          load: () => fetchFarmerVisitDocument(farmerCode, d),
        })),
        error: null,
      }),
      (err: unknown) => ({ rows: [], error: errorText(err, "Could not load the visit documents.") }),
    );
    const grievance: Promise<Part> = listFarmerGrievanceDocuments(farmerCode).then(
      (page) => ({ rows: grievanceRows(farmerCode, page), error: null }),
      (err: unknown) => ({ rows: [], error: errorText(err, "Could not load the grievance documents.") }),
    );
    void Promise.all([visit, grievance]).then(([v, g]) => live && setLoaded({ farmer: farmerCode, visit: v, grievance: g }));
    return () => {
      live = false;
    };
  }, [farmerCode]);

  const current = loaded?.farmer === farmerCode ? loaded : null;
  const shownTab: DocTab = limit ? "all" : tab;

  const { rows, errors } = useMemo(() => {
    if (!current) return { rows: [] as DocRow[], errors: [] as string[] };
    const parts = shownTab === "visit" ? [current.visit] : shownTab === "grievance" ? [current.grievance] : [current.visit, current.grievance];
    const all = parts.flatMap((p) => p.rows).sort(byNewest);
    return { rows: limit ? all.slice(0, limit) : all, errors: parts.flatMap((p) => (p.error ? [p.error] : [])) };
  }, [current, shownTab, limit]);

  // The file is read and shown in a dialog on this page (the image whole, a PDF in the browser's viewer).
  const view = async (doc: DocRow) => {
    setOpenError(null);
    setOpening(doc.key);
    try {
      const file = await doc.load();
      showFile(file.blob, file.name);
    } catch (err) {
      setOpenError(errorText(err, "Could not open the document."));
    } finally {
      setOpening(null);
    }
  };

  const tabs = [
    { key: "all" as const, label: "All", count: current ? current.visit.rows.length + current.grievance.rows.length : undefined },
    { key: "visit" as const, label: "Visit documents", count: current?.visit.rows.length },
    { key: "grievance" as const, label: "Grievance documents", count: current?.grievance.rows.length },
  ];

  return (
    <SectionCard title="Documents" description="Documents attached to this farmer's visits and grievances" bodyClassName="p-0">
      {!limit && <SegmentTabs label="Document source" tabs={tabs} active={tab} onChange={setTab} className="rounded-none border-x-0 border-t-0 shadow-none" />}
      {openError && <p className="border-b border-line px-4 py-2.5 text-[13px] text-danger">{openError}</p>}
      {current && rows.length > 0 && errors.map((e) => <p key={e} className="border-b border-line px-4 py-2.5 text-[13px] text-danger">{e}</p>)}
      {!current ? (
        <p className="px-4 py-8 text-center text-[13.5px] text-muted">Loading documents…</p>
      ) : rows.length === 0 && errors.length > 0 ? (
        <div className="space-y-1 px-4 py-8 text-center text-[13.5px] text-danger">
          {errors.map((e) => <p key={e}>{e}</p>)}
        </div>
      ) : rows.length === 0 ? (
        <p className="px-4 py-8 text-center text-[13.5px] text-muted">No documents</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-[13.5px]">
            <thead className="bg-surface-alt text-[12.5px] font-semibold text-muted">
              <tr>
                <th className="px-4 py-2.5">Document</th>
                <th className="px-4 py-2.5">Source</th>
                <th className="px-4 py-2.5">Captured on</th>
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.key} className="border-t border-line">
                  <td className="px-4 py-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-brand-border-soft bg-brand-wash text-brand-green">
                        <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          {isAudio(d.name) ? <><path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" /></> : <><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" /><path d="M14 2v6h6" /></>}
                        </svg>
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-ink" title={d.name}>{d.name}</p>
                        <p className="text-[12px] text-muted">{d.kind}</p>
                      </div>
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <p className="font-medium text-ink">{d.reference}</p>
                    <p className="text-[12px] text-muted">{d.source}</p>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-ink-soft">{capturedOn(d.at)}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    {d.blocked ? (
                      <span className="text-[12.5px] text-muted" title="The file opens once its virus scan is Clean.">{d.blocked}</span>
                    ) : (
                      <RowAction icon="view" onClick={() => void view(d)}>
                        {opening === d.key ? "Opening…" : "View"}
                      </RowAction>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {viewer}
    </SectionCard>
  );
}
