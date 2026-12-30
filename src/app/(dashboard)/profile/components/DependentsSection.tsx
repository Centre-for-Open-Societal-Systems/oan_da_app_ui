"use client";

import { useState } from "react";
import { familyAddRequest, familyDeleteRequest, familyUpdateRequest, type FamilyMemberInput, type ProfileFamilyMember, type ProfileListRequest, useEditsNeedApproval } from "@/features/profile";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { MENU_ICONS, RowMenu } from "@/components/ui/RowMenu";
import { CODE_ATTRIBUTES, useCodeName } from "@/features/codes";
import { getInitials } from "@/features/farmers";
import { AddDependentModal } from "./AddDependentModal";
import { ConfirmRequestModal } from "./ConfirmRequestModal";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// "1993-09-22" -> "22 Sep 1993"; anything else is shown as sent, an empty value as "—".
function formatDate(iso: string | null | undefined) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  if (!m) return iso || "—";
  return `${m[3]} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

interface Props {
  /** `profile.family_members` from GET /profile/my_profile; empty when the profile could not be read. */
  members?: ProfileFamilyMember[];
  /** Sends a change request for the record shown; left out for a viewer who only reads it. */
  onRequest?: (request: ProfileListRequest, label: string) => Promise<void>;
  /** Whose record the texts speak of: "your" on My Profile (the default), "this DA's" on another DA's profile. */
  whose?: string;
}

// The family members on the registry record. Adding, editing and removing one each send a change request (section
// "Family members"); the table shows the approved record, and a request still waiting is listed under "My change
// requests".
export function DependentsSection({ members = [], onRequest, whose = "your" }: Props) {
  const needsApproval = useEditsNeedApproval();
  // The form: closed, open for a new member, or open on the member being edited.
  const [form, setForm] = useState<{ member: ProfileFamilyMember | null } | null>(null);
  const [removing, setRemoving] = useState<ProfileFamilyMember | null>(null);
  // A relationship is held as its DA_RELATIONSHIP code; its name is read from Master Data.
  const relationshipName = useCodeName(CODE_ATTRIBUTES.relationship);

  const save = async (input: FamilyMemberInput) => {
    if (!onRequest) return;
    await onRequest(form?.member ? familyUpdateRequest(form.member, input) : familyAddRequest(input), "family member");
  };

  const columns: Column<ProfileFamilyMember>[] = [
    {
      key: "sno",
      header: "S.No.",
      className: "w-16 min-w-[64px] text-center",
      cell: (m) => <span className="text-center font-mono text-[13px] text-muted">{members.indexOf(m) + 1}</span>,
    },
    {
      key: "name",
      header: "Family Member Name",
      cell: (m) => (
        <div className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-[11px] font-semibold text-indigo-600">
            {getInitials(m.name || "—")}
          </span>
          <span className="font-semibold text-ink">{m.name || "—"}</span>
        </div>
      ),
    },
    { key: "relationship", header: "Relationship", cell: (m) => <span className="text-ink-soft">{relationshipName(m.relationship) || "—"}</span> },
    { key: "dob", header: "Date of birth", cell: (m) => <span className="text-ink-soft">{formatDate(m.date_of_birth)}</span> },
    ...(onRequest
      ? [
          {
            key: "actions",
            header: "Action",
            align: "center" as const,
            className: "w-20 text-center",
            cell: (m: ProfileFamilyMember) => (
              <div className="flex items-center justify-center">
                <RowMenu
                  openOnHover
                  label={`Actions for ${m.name || "family member"}`}
                  items={[
                    { label: "Edit", onSelect: () => setForm({ member: m }) },
                    { label: "Remove", icon: MENU_ICONS.cancel, tone: "danger", onSelect: () => setRemoving(m) },
                  ]}
                />
              </div>
            ),
          },
        ]
      : []),
  ];

  return (
    <Card className="overflow-hidden p-0 shadow-card">
      <div className="flex flex-col gap-3 border-b border-line bg-surface/40 px-5 py-3.5 sm:px-6 sm:py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-[15px] font-semibold text-ink">Family members / dependents</h2>
            <span className="rounded-full border border-line bg-white px-2 py-0.5 text-[11px] font-semibold text-ink-soft shadow-2xs">
              {members.length}
            </span>
          </div>
          <p className="mt-0.5 text-[12.5px] text-ink-soft">{onRequest ? (needsApproval ? "Add, edit or remove a family member; each change needs approval" : "Add, edit or remove a family member") : `The family members on ${whose} registry record`}</p>
        </div>
        {onRequest && (
          <Button type="button" variant="brandOutline" size="md" onClick={() => setForm({ member: null })} className="w-fit shrink-0">
            + Add family member
          </Button>
        )}
      </div>

      <DataTable
        columns={columns}
        rows={members}
        rowKey={(m) => m.id}
        minWidth="680px"
        paginate={false}
        itemLabel="family members"
        emptyTitle="No family members yet"
        emptyHint={onRequest ? (needsApproval ? "Add a family member to send it for approval." : "Add a family member.") : undefined}
      />

      <AddDependentModal isOpen={form !== null} member={form?.member} onClose={() => setForm(null)} onSubmit={save} />
      <ConfirmRequestModal
        subject={removing ? { title: "Remove Family Member", message: `Ask to remove ${removing.name || "this family member"} from ${whose} record?` } : null}
        onClose={() => setRemoving(null)}
        onConfirm={async () => {
          if (removing && onRequest) await onRequest(familyDeleteRequest(removing), "family member");
        }}
      />
    </Card>
  );
}
