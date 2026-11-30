"use client";

import { Banner } from "@/components/ui/Banner";
import { livestockDetailsTabs, noLivestockHolding, type Farmer, type LivestockOverview } from "@/features/farmers";
import { LivestockDetailsSection } from "./LivestockDetailsSection";

// The profile's "Livestock Details": the farmer's newest holding, shown in full.
export function LivestockRecordsPanel({ overview, error, farmer }: { overview: LivestockOverview | null; error?: string; farmer: Farmer }) {
  if (error) return <Banner tone="error" title="Livestock details could not be loaded">{error}</Banner>;
  // With no records the sections still show: the Farmer tab from the profile, the rest as "None recorded".
  if (!overview?.holdings.length) {
    return (
      <div className="flex flex-col gap-4">
        <Banner tone="info" title="No livestock on record">
          The registry returned no livestock submissions or records for {farmer.regId ?? farmer.id}. A submitted Livestock Survey shows here.
        </Banner>
        <LivestockDetailsSection tabs={livestockDetailsTabs(noLivestockHolding(farmer), farmer.name)} />
      </div>
    );
  }

  const [newest] = overview.holdings;
  return <LivestockDetailsSection key={newest.key} tabs={livestockDetailsTabs(newest, farmer.name)} />;
}
