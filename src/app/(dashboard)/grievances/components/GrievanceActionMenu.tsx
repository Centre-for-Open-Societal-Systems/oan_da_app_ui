"use client";

import { HoverActionMenu, MENU_ICONS } from "@/components/ui/HoverActionMenu";

interface Props {
  ticketId: string;
  onUploadEvidence: () => void;
  onView: () => void;
}

// The grievance row's actions behind the shared three-dot hover menu.
export function GrievanceActionMenu({ ticketId, onUploadEvidence, onView }: Props) {
  return (
    <HoverActionMenu
      label={`Actions for grievance ${ticketId}`}
      items={[
        { label: "Upload Evidence", icon: MENU_ICONS.upload, onSelect: onUploadEvidence },
        { label: "View", icon: MENU_ICONS.view, onSelect: onView },
      ]}
    />
  );
}
