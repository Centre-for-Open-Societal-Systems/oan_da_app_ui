"use client";

import { useState } from "react";
import { PageHeader } from "@/components/ui/PageHeader";
import { SegmentTabs } from "@/components/ui/SegmentTabs";
import { HierarchyTree } from "./HierarchyTree";
import { SupervisorsTeams } from "./SupervisorsTeams";

type Tab = "hierarchy" | "teams";

const TABS = [
  {
    key: "hierarchy" as const,
    label: "Hierarchy",
    icon: (
      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="9" y="3" width="6" height="4" rx="1" />
        <rect x="2" y="17" width="6" height="4" rx="1" />
        <rect x="16" y="17" width="6" height="4" rx="1" />
        <path d="M12 7v4m0 0H5v6m7-6h7v6" />
      </svg>
    ),
  },
  {
    key: "teams" as const,
    label: "Supervisors and teams",
    icon: (
      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
      </svg>
    ),
  },
];

const HIERARCHY_TEXT = "Who reports to whom, from the region down to each Development Agent. Targets, appraisals and leave follow these reporting lines.";

// Org Hierarchy: the employee tree from the DA Hierarchy (GET /agents/my-team/tree), and the Supervisors in scope
// from the same tree. No actions on either tab.
export function OrgHierarchy() {
  const [tab, setTab] = useState<Tab>("hierarchy");

  return (
    <div className="flex w-full flex-col gap-4">
      <PageHeader
        title={tab === "hierarchy" ? "Org Hierarchy" : undefined}
        hiddenTitle="Org Hierarchy"
        // The teams tab has no description line.
        description={tab === "hierarchy" ? HIERARCHY_TEXT : undefined}
        showDescription
        tabBar={<SegmentTabs tabs={TABS} active={tab} onChange={setTab} label="Org hierarchy views" />}
      />
      {tab === "hierarchy" ? <HierarchyTree /> : <SupervisorsTeams />}
    </div>
  );
}
