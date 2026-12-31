import type { ReactNode } from "react";
import { PageHeader } from "@/components/ui/PageHeader";
import { FARMER_PAGE_TABS } from "@/features/farmers";

interface FarmersPageHeaderProps {
  actions?: ReactNode;
}

export function FarmersPageHeader({ actions }: FarmersPageHeaderProps = {}) {
  return (
    <PageHeader
      tabs={FARMER_PAGE_TABS}
      activeHref="/farmers"
      title="My Farmers"
      description="Farmers linked to you across your kebeles; the total is shown on the list below"
      actions={<div className="flex w-full sm:w-auto items-center gap-2 sm:gap-2.5">{actions}</div>}
    />
  );
}
