"use client";

import { useState } from "react";
import type { ProfileFamilyMember } from "@/features/profile";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Pill, type PillTone } from "@/components/ui/Pill";
import { CODE_ATTRIBUTES, useCodeName } from "@/features/codes";
import { getInitials } from "@/features/farmers";
import { AddDependentModal, type NewDependent } from "./AddDependentModal";

type DependentStatus = "Verified" | "Pending approval";

interface Dependent {
  id: string;
  name: string;
  relationship: string;
  dateOfBirth: string; // ISO yyyy-mm-dd, or "" when the registry has none
  status: DependentStatus;
}

const STATUS_TONES: Record<DependentStatus, PillTone> = {
  Verified: "green",
  "Pending approval": "amber",
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// "1993-09-22" -> "22 Sep 1993"; anything else is shown as sent, an empty value as "—".
function formatDate(iso: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso || "—";
  return `${m[3]} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

/** A registry family member as a table row (the relationship still a code); it is on the approved record, so it shows as Verified. */
const fromRegistry = (m: ProfileFamilyMember): Dependent => ({
  id: m.id,
  name: m.name || "—",
  relationship: m.relationship || "—",
  dateOfBirth: m.date_of_birth ?? "",
  status: "Verified",
});

interface Props {
  /** `profile.family_members` from GET /profile/my_profile; empty when the profile could not be read. */
  members?: ProfileFamilyMember[];
}

export function DependentsSection({ members = [] }: Props) {
  // Entries added here stay on this page only: there is no API to add a family member yet.
  const [added, setAdded] = useState<Dependent[]>([]);
  const [isAdding, setIsAdding] = useState(false);
  // A relationship is held as its DA_RELATIONSHIP code, in the registry's rows and the ones added here; its name is read from Master Data.
  const relationshipName = useCodeName(CODE_ATTRIBUTES.relationship);
  const dependents = [...added, ...members.map(fromRegistry)].map((d) => ({ ...d, relationship: relationshipName(d.relationship) }));

  // New entries always start as pending — the Woreda officer verifies them
  const handleAdd = (dep: NewDependent) => {
    setAdded((prev) => [{ id: `${Date.now()}`, ...dep, status: "Pending approval" }, ...prev]);
  };

  const columns: Column<Dependent>[] = [
    {
      key: "sno",
      header: "S.No.",
      className: "w-16 min-w-[64px] text-center",
      cell: (dep) => (
        <span className="text-center font-mono text-[13px] text-muted">
          {dependents.indexOf(dep) + 1}
        </span>
      ),
    },
    {
      key: "name",
      header: "Family Member Name",
      cell: (dep) => (
        <div className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-[11px] font-semibold text-indigo-600">
            {getInitials(dep.name)}
          </span>
          <span className="font-semibold text-ink">{dep.name}</span>
        </div>
      ),
    },
    { key: "relationship", header: "Relationship", cell: (dep) => <span className="text-ink-soft">{dep.relationship}</span> },
    { key: "dob", header: "Date of birth", cell: (dep) => <span className="text-ink-soft">{formatDate(dep.dateOfBirth)}</span> },
    { key: "status", header: "Status", cell: (dep) => <Pill tone={STATUS_TONES[dep.status]}>{dep.status}</Pill> },
  ];

  return (
    <Card className="overflow-hidden p-0 shadow-card">
      <div className="flex flex-col gap-3 border-b border-line bg-surface/40 px-5 py-3.5 sm:px-6 sm:py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-[15px] font-semibold text-ink">Family members / dependents</h2>
            <span className="rounded-full border border-line bg-white px-2 py-0.5 text-[11px] font-semibold text-ink-soft shadow-2xs">
              {dependents.length}
            </span>
          </div>
          <p className="mt-0.5 text-[12.5px] text-ink-soft">Add or update dependents; new entries need approval</p>
        </div>
        <Button type="button" variant="brandOutline" size="md" onClick={() => setIsAdding(true)} className="w-fit shrink-0">
          + Add dependent
        </Button>
      </div>

      <DataTable
        columns={columns}
        rows={dependents}
        rowKey={(dep) => dep.id}
        minWidth="680px"
        paginate={false}
        itemLabel="dependents"
        emptyTitle="No dependents yet"
        emptyHint="Add a family member to start their approval."
      />
      <AddDependentModal isOpen={isAdding} onClose={() => setIsAdding(false)} onSubmit={handleAdd} />
    </Card>
  );
}
