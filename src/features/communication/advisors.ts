import type { PillTone } from "@/components/ui/Pill";

// MoA subject-matter experts a DA can reference for specialist advisory support.
// A reference directory only — not an HR record of MoA staff.

export type AdvisorStatus = "Active" | "On leave" | "Inactive";

export const EXPERTISE_AREAS = ["Crop protection", "Soil fertility", "Livestock health", "Irrigation", "Horticulture", "Agronomy", "Natural resources", "Agri-finance"] as const;
export type ExpertiseArea = (typeof EXPERTISE_AREAS)[number];

export interface Advisor {
  id: string;
  name: string;
  expertise: ExpertiseArea;
  unit: string;
  region: string;
  woreda: string;
  phone: string;
  email: string;
  status: AdvisorStatus;
  /** "DD Mon YYYY, HH:MM" in EAT. */
  updatedAt: string;
  availability: string;
}

export const ADVISOR_STATUS_TONE: Record<AdvisorStatus, PillTone> = { Active: "green", "On leave": "amber", Inactive: "red" };

/** Date part of `updatedAt` for compact table cells. */
export const advisorUpdatedDate = (a: Advisor) => a.updatedAt.split(",")[0];

/** Second half of the "Directory status" line on the advisor page. */
export const advisorStatusNote = (a: Advisor) => (a.status === "Active" ? "available in directory" : a.availability.toLowerCase());

/**
 * The area filter the directory opens with: the user's own Woreda (GET /me), else their own Region, by name as the
 * advisors hold it. Null when /me gives neither (an Admin) or no advisor is listed there, so the list is not left empty.
 */
export function defaultAdvisorArea(
  location: { region?: { name: string } | null; woreda?: { name: string } | null } | null | undefined,
  advisors: Pick<Advisor, "region" | "woreda">[],
): { key: "region" | "woreda"; value: string } | null {
  const same = (a: string, b: string | undefined) => !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
  for (const key of ["woreda", "region"] as const) {
    const value = advisors.find((a) => same(a[key], location?.[key]?.name))?.[key];
    if (value) return { key, value };
  }
  return null;
}
