export type VisitStatus = "Confirmed" | "Planned" | "Completed" | "Missed";

export interface VisitRecord {
  id: string;
  date: string;
  time: string;
  /** The DA's name (their DA-ID until the backend sends the name). */
  agent: string;
  /** The DA's DA-ID; absent on sample records. */
  daId?: string;
  /** Frappe User (email) the visit belongs to; absent until the backend sends it. */
  ownerUser?: string;
  farmerId: string;
  farmerName: string;
  farmerEmail: string;
  farmerAvatar?: string;
  kebele: string;
  purpose: string;
  status: VisitStatus;
  plotRef: string;
  /** The plot as it was shown when the visit was planned (plot_name): what the screens show, never the plot id. */
  plotName?: string;
  durationMin: number;
  /** Supervisor who assigned this visit to the DA; absent when the DA planned it themselves. */
  assignedBy?: string;
  /** Backend physical status (e.g. "In progress"); absent on sample records. */
  physicalStatus?: string;
  /** The planned day, "2026-11-24"; absent on sample records. */
  scheduledDate?: string;
  /** Visit type chosen at planning (Crop Survey, Advisory …); absent on sample records. */
  visitType?: string;
}

export interface VisitTimelineEntry {
  label: string;
  by?: string;
  when: string;
  done: boolean;
}

export type PlannerStatus = "scheduled" | "completed" | "overdue";

export interface PlannerVisit {
  id: string;
  time: string;
  /** The farmer's name, or a gathering's title. */
  farmerName: string;
  kebele: string;
  status: PlannerStatus;
  /** A farmer gathering (GET /gatherings) shown next to the visits; it has no visit detail page. */
  gathering?: true;
  /** A Planned gathering, which can be marked completed. */
  completable?: boolean;
}

export type ArrivalState = "done" | "confirmed" | "tentative";

export interface TodaysVisit {
  id: string;
  farmerName: string;
  plannedArrival: string;
  state: ArrivalState;
  note: string;
  /** Kebele and registered parcel, shown in "View locations". */
  kebele?: string;
  parcel?: string;
  /** Parcel coordinates (decimal degrees) for the Maps link. */
  lat?: number;
  lng?: number;
  /** A farmer gathering, not a visit. */
  gathering?: true;
  /** A Planned gathering, which can be marked completed. */
  completable?: boolean;
}

export type EvidenceBadge = "VERIFIED" | "AGRILEARN · AUTO" | "PENDING VERIFICATION";

export interface EvidenceDocument {
  title: string;
  badge: EvidenceBadge;
  meta: string;
  file?: string;
}

export interface SubmittedOutcome {
  farmerName: string;
  kebele: string;
  purpose: string;
  summary: string;
  date: string;
}
