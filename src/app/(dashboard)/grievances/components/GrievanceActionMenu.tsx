"use client";

import { MENU_ICONS, RowMenu } from "@/components/ui/RowMenu";

interface Props {
  ticketId: string;
  onUploadEvidence: () => void;
  onView: () => void;
}

// The grievance row's actions behind the shared three-dot menu.
export function GrievanceActionMenu({ ticketId, onUploadEvidence, onView }: Props) {
  return (
    <RowMenu
      openOnHover
      label={`Actions for grievance ${ticketId}`}
      items={[
        { label: "Upload Evidence", icon: MENU_ICONS.upload, onSelect: onUploadEvidence },
        { label: "View", icon: MENU_ICONS.view, onSelect: onView },
      ]}
    />
  );
}
