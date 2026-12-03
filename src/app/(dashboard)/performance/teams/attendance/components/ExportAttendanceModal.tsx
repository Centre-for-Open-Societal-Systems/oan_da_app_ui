"use client";

import { useEffect, useRef, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Checkbox } from "@/components/ui/Checkbox";
import { cn } from "@/lib/utils";
import type { CsvColumn } from "@/lib/download";
import { downloadTable, type ExportFormat } from "@/lib/export";
import { attendanceExportRows, type AttendanceExportRow } from "./attendanceData";
import { useAttendanceSource } from "./attendanceSource";
import { AgentDropdownMenu } from "./AgentDropdownMenu";

interface ExportAttendanceModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** After the file was saved, with the number of rows in it. */
  onExport: (format: ExportFormat, rows: number) => void;
  /** The dates on screen (YYYY-MM-DD); their attendance is already loaded, so that is what is exported. */
  from: string;
  to: string;
  /** The same dates as the page shows them, e.g. "01 – 07 Dec 2026". */
  rangeLabel: string;
  /** The attendance is still loading: nothing to export yet. */
  loading?: boolean;
  initialSelectedAgentIds?: Set<string>;
}

  export function ExportAttendanceModal(props: ExportAttendanceModalProps) {
    if (!props.isOpen) return null;
    return <ExportAttendanceModalContent {...props} />;
  }

function ExportAttendanceModalContent({
  isOpen,
  onClose,
  onExport,
  from,
  to,
  rangeLabel,
  loading = false,
  initialSelectedAgentIds,
}: ExportAttendanceModalProps) {
  const src = useAttendanceSource();
  const { agents } = src;
  const [format, setFormat] = useState<ExportFormat>("xlsx");

  const [selectedAgentIds, setSelectedAgentIds] = useState<Set<string>>(() =>
    initialSelectedAgentIds && initialSelectedAgentIds.size > 0
      ? new Set(initialSelectedAgentIds)
      : new Set(agents.map((a) => a.id))
  );
  const [agentDropdownOpen, setAgentDropdownOpen] = useState(false);

  const [includeTimes, setIncludeTimes] = useState(true);
  const [includeHours, setIncludeHours] = useState(true);
  const agentDropdownRef = useRef<HTMLDivElement>(null);

  // Close dropdowns on outside click
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (agentDropdownRef.current && !agentDropdownRef.current.contains(e.target as Node)) {
        setAgentDropdownOpen(false);
      }
    }
    if (agentDropdownOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [agentDropdownOpen]);

  // Date, agent and status always; times and hours as ticked. The list API sends no GPS or notes.
  const exportFile = () => {
    const rows = attendanceExportRows(src, selectedAgentIds, from, to);
    const columns: CsvColumn<AttendanceExportRow>[] = [
      { header: "Date", value: (r) => r.date },
      { header: "Day", value: (r) => r.day },
      { header: "DA-ID", value: (r) => r.daId },
      { header: "Agent", value: (r) => r.agent },
      { header: "Kebele", value: (r) => r.kebele },
      { header: "Status", value: (r) => r.status },
      ...(includeTimes
        ? [
            { header: "Check-in", value: (r: AttendanceExportRow) => r.checkIn },
            { header: "Check-out", value: (r: AttendanceExportRow) => r.checkOut },
          ]
        : []),
      ...(includeHours ? [{ header: "Hours", value: (r: AttendanceExportRow) => r.hours }] : []),
    ];
    downloadTable(format, `attendance-${from}${to === from ? "" : `-to-${to}`}`, rows, columns, "Team attendance");
    onExport(format, rows.length);
  };

  const allAgentsSelected = selectedAgentIds.size === agents.length;
  const singleAgent =
    selectedAgentIds.size === 1
      ? agents.find((a) => selectedAgentIds.has(a.id))
      : null;

  const agentsLabel = allAgentsSelected
    ? `All agents (${agents.length})`
    : singleAgent
      ? singleAgent.name
      : selectedAgentIds.size === 0
        ? `All agents (${agents.length})`
        : `${selectedAgentIds.size} agents`;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title=""
      hideHeader
      className="max-w-[500px] rounded-2xl overflow-visible p-0 shadow-2xl border border-slate-100"
      bodyClassName="p-0 overflow-visible"
    >
      <div className="flex flex-col bg-white rounded-2xl">
        {/* Top Header Section (compact, no duplicate inner padding) */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 pt-4 pb-3.5">
          <div className="flex items-start gap-3">
            {/* Green Download Icon Container */}
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-brand-green">
              <svg
                className="h-5 w-5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
            </div>

            {/* Title & Subtitle */}
            <div>
              <h2 id="modal-title" className="text-[17px] font-bold text-slate-900 leading-tight">
                Export attendance
              </h2>
              <p className="mt-0.5 text-[12.5px] text-slate-500 leading-snug">
                Download the report for the range and agents you chose.
              </p>
            </div>
          </div>

          {/* Circular Close Button */}
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 transition-colors cursor-pointer"
            aria-label="Close"
          >
            <svg
              className="h-4 w-4 stroke-[2.5]"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        {/* Body Content */}
        <div className="px-5 py-4">
          {/* Format Selector */}
          <div>
            <label className="block text-[13px] font-semibold text-slate-700 mb-2">
              Format
            </label>
            <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-white p-1 text-[13.5px] font-semibold">
              <button
                type="button"
                onClick={() => setFormat("xlsx")}
                className={cn(
                  "rounded-lg py-2 transition-all text-center cursor-pointer",
                  format === "xlsx"
                    ? "bg-brand-green text-white shadow-xs"
                    : "text-slate-700 hover:bg-slate-50 font-medium"
                )}
              >
                Excel (.xlsx)
              </button>
              <button
                type="button"
                onClick={() => setFormat("pdf")}
                className={cn(
                  "rounded-lg py-2 transition-all text-center cursor-pointer",
                  format === "pdf"
                    ? "bg-brand-green text-white shadow-xs"
                    : "text-slate-700 hover:bg-slate-50 font-medium"
                )}
              >
                PDF
              </button>
              <button
                type="button"
                onClick={() => setFormat("csv")}
                className={cn(
                  "rounded-lg py-2 transition-all text-center cursor-pointer",
                  format === "csv"
                    ? "bg-brand-green text-white shadow-xs"
                    : "text-slate-700 hover:bg-slate-50 font-medium"
                )}
              >
                CSV
              </button>
            </div>
          </div>

          {/* Date range & Agents Row */}
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {/* Date range: the dates on screen, whose attendance is loaded */}
            <div>
              <span className="block text-[13px] font-semibold text-slate-700 mb-1.5">Date range</span>
              <div className="flex h-10 w-full items-center rounded-lg border border-slate-200 bg-slate-50 px-3.5 text-[13.5px] text-slate-800">
                <span className="truncate">{rangeLabel}</span>
              </div>
              <p className="mt-1 text-[12px] text-muted">The dates on screen; change them on the page.</p>
            </div>

            {/* Agents dropdown */}
            <div className="relative" ref={agentDropdownRef}>
              <label className="block text-[13px] font-semibold text-slate-700 mb-1.5">
                Agents
              </label>
              <button
                type="button"
                onClick={() => {
                  setAgentDropdownOpen((o) => !o);
                }}
                className="flex h-10 w-full items-center justify-between rounded-lg border border-slate-200 bg-white px-3.5 text-[13.5px] text-slate-800 shadow-2xs hover:border-slate-300 transition-colors cursor-pointer"
              >
                <span className="truncate">{agentsLabel}</span>
                <svg
                  className={cn(
                    "h-4 w-4 text-slate-500 shrink-0 transition-transform ml-1.5",
                    agentDropdownOpen && "rotate-180"
                  )}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M6 9l6 6 6-6" />
                </svg>
              </button>

              {/* Multi-Agent Dropdown with checkboxes on the LEFT */}
              {agentDropdownOpen && (
                <div className="absolute right-0 top-full mt-1.5 z-50">
                  <AgentDropdownMenu
                    selectedAgentIds={selectedAgentIds}
                    onChange={setSelectedAgentIds}
                    onClose={() => setAgentDropdownOpen(false)}
                  />
                </div>
              )}
            </div>
          </div>

          {/* Include Section */}
          <div className="mt-4">
            <label className="block text-[13px] font-semibold text-slate-700 mb-2.5">
              Include
            </label>
            <div className="flex flex-col gap-2.5 text-[13.5px] text-slate-800 font-medium">
              <label className="flex items-center gap-2.5 cursor-pointer">
                <Checkbox
                  checked={includeTimes}
                  onChange={(e) => setIncludeTimes(e.target.checked)}
                />
                <span>Check-in and check-out times</span>
              </label>
              <label className="flex items-center gap-2.5 cursor-pointer">
                <Checkbox
                  checked={includeHours}
                  onChange={(e) => setIncludeHours(e.target.checked)}
                />
                <span>Hours worked</span>
              </label>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 px-5 py-3.5 bg-white rounded-b-2xl">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white px-5 py-2 text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50 transition-colors shadow-2xs cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => {
              exportFile();
              onClose();
            }}
            className="rounded-lg bg-brand-green hover:bg-emerald-700 text-white px-5 py-2 text-[13.5px] font-semibold shadow-2xs transition-colors flex items-center gap-2 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
          >
            <svg
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
            <span>Export</span>
          </button>
        </div>
      </div>
    </Modal>
  );
}
