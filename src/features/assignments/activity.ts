import type { AssignmentStatus } from "./data";

// "Recent assignment activity": the latest Kebele postings and transfers (GET /assignments) and farmer assignments
// (GET /farmer-assignments), newest first, as one-line events.

/** A Kebele assignment, as the activity needs it. */
export interface KebeleEventSource {
  assignmentId: string;
  daId: string;
  agent: string;
  kebeleCode: string;
  kebeleName: string;
  state: AssignmentStatus;
  /** ISO date (or date-time). */
  effectiveDate: string | null;
}

/** A farmer assignment, as the activity needs it. */
export interface FarmerEventSource {
  id: string;
  daId: string;
  agent: string;
  farmer: string;
  /** "2026-12-03 15:00:00". */
  assignedAt: string | null;
}

export interface AssignmentActivity {
  id: string;
  text: string;
  /** ISO date or date-time, for ordering and the "Today · 10:42 AM" line. */
  at: string | null;
}

const PENDING: readonly AssignmentStatus[] = ["Proposed", "Validated", "Flagged"];
const byTime = (a: string | null, b: string | null) => (b ?? "").localeCompare(a ?? "");

/**
 * The events, newest first (at most `limit`). A Kebele that moves from one agent to another reads "transferred from
 * A to B"; a posting not yet in force "awaiting confirmation". With `selfDaId` (a DA's own page) the agent reads "you".
 */
export function assignmentActivity(
  kebeles: readonly KebeleEventSource[],
  farmers: readonly FarmerEventSource[],
  { selfDaId, limit = 5 }: { selfDaId?: string | null; limit?: number } = {},
): AssignmentActivity[] {
  // DA-IDs are compared without case: /assignments sends them in upper case, a login's DA-ID may be lower case.
  const self = selfDaId?.toUpperCase();
  const who = (daId: string, name: string) => (self && daId.toUpperCase() === self ? "you" : name || daId);
  const events: AssignmentActivity[] = [];

  // Each Kebele's postings oldest first, so a change of agent shows as a transfer.
  const perKebele = new Map<string, KebeleEventSource[]>();
  for (const k of kebeles) perKebele.set(k.kebeleCode, [...(perKebele.get(k.kebeleCode) ?? []), k]);
  for (const rows of perKebele.values()) {
    const ordered = [...rows].sort((a, b) => (a.effectiveDate ?? "").localeCompare(b.effectiveDate ?? "") || a.assignmentId.localeCompare(b.assignmentId));
    ordered.forEach((k, i) => {
      const prior = ordered.slice(0, i).reverse().find((p) => !PENDING.includes(p.state));
      const kebele = `${k.kebeleName} Kebele`;
      const text = PENDING.includes(k.state)
        ? `${kebele} assignment ${k.state === "Flagged" ? "flagged (out-of-bounds)" : "awaiting confirmation"}`
        : prior && prior.daId !== k.daId
          ? `${kebele} transferred from ${who(prior.daId, prior.agent)} to ${who(k.daId, k.agent)}`
          : `${kebele} assigned to ${who(k.daId, k.agent)}`;
      events.push({ id: `k-${k.assignmentId}`, text, at: k.effectiveDate });
    });
  }

  for (const f of farmers) events.push({ id: `f-${f.id}`, text: `${f.farmer} assigned to ${who(f.daId, f.agent)}`, at: f.assignedAt });

  return events.sort((a, b) => byTime(a.at, b.at)).slice(0, limit);
}

/** "Today · 10:42 AM", "Yesterday · 3:15 PM", "30 Nov · 11:20 AM"; the time is left out for a date alone. */
export function activityTime(at: string | null, now = new Date()): string {
  if (!at) return "";
  const hasTime = at.length > 10;
  const d = new Date(hasTime ? at.replace(" ", "T") : `${at.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return at;
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86_400_000);
  const date =
    diff === 0
      ? "Today"
      : diff === 1
        ? "Yesterday"
        : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) });
  return hasTime ? `${date} · ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}` : date;
}
