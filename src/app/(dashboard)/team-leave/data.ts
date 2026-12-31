export interface TeamLeaveRow {
  id: string;
  agent: string;
  kebele: string;
  type: string;
  /** ISO dates. */
  start: string;
  end: string;
  cover: string | null;
}

export interface WaitingRequest extends TeamLeaveRow {
  /** Working days requested. */
  days: number;
  daysAgo: number;
  /** The agent's balance of this leave type before the request; null when the type is not deducted from a balance. */
  balance: { left: number; total: number } | null;
}

/** DAs who can take over a kebele, nearest first. */
export const COVER_CANDIDATES = [
  { agent: "Hirut Abdisa", kebele: "Bari Abo" },
  { agent: "Gemechu Dinsa", kebele: "Lume" },
  { agent: "Dawit Kebede", kebele: "Tulu Sangota" },
  { agent: "Tigist Mulugeta", kebele: "Seden Kite" },
];

export const firstName = (name: string) => name.split(" ")[0];
