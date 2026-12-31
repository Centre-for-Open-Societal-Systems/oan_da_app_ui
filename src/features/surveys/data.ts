import type { PillTone } from "@/components/ui/Pill";

// FR-09d Farmer Satisfaction Surveys. Shapes follow the DA Services Surveys API (see api.ts).

export type ResponseType = "consent" | "auto" | "lookup" | "rating" | "single" | "multi" | "text";

/**
 * The consent step the capture form takes before the questions. It is not a template question: the answer goes to
 * the response's own `consent` field. Older templates also stored consent / Farmer ID / Kebele rows; the form drops them.
 */
export const CONSENT_STEP: Parameter = {
  id: "consent",
  order: 0,
  prompt: "The farmer consents to take part in this survey and understands responses are used to improve extension services.",
  type: "consent",
  required: true,
  helper: "A declined consent ends the response.",
};

export interface Parameter {
  id: string;
  order: number;
  /** English prompt. */
  prompt: string;
  type: ResponseType;
  required: boolean;
  options?: string[];
  helper?: string;
  prefill?: string;
  /** Non-English prompts keyed by language ("Amharic", "Afaan Oromoo"). */
  translations?: Record<string, string>;
  /** Only shown when the referenced parameter has this value (skip logic; seed templates only). */
  condition?: { parameterId: string; equals: string };
}

export type ResponseStatus = "Draft" | "Queued" | "Synced" | "Rejected" | "Conflict" | "Declined";
export type SurveyType = "Satisfaction" | "Service quality" | "Needs assessment";
export type SurveyStatus = "Open" | "Closing soon" | "Closed";
export type AssignmentMode = "Woreda" | "Selected";

/** A published survey template / assigned survey task (serialize_survey). */
export interface SurveyTask {
  id: string;
  name: string;
  templateVersion: string;
  type: SurveyType;
  /** Display dates, e.g. "08 Sep 2026". */
  window: { open: string; close: string };
  /** ISO yyyy-mm-dd, for edits and the capture window check. */
  window_open: string;
  window_close: string;
  languages: string[];
  targetFarmers: number;
  collected: number;
  queued: number;
  status: SurveyStatus;
  estMinutes: number;
  /** Canonical farmer ids already answered (one response per farmer per survey, across DAs). */
  answered: string[];
  /** Farmer ids who declined consent for this survey: they cannot respond again either (DA-675). Older backends omit it. */
  declined?: string[];
  region?: string | null;
  zone?: string | null;
  woreda?: string | null;
  created_by_user?: string | null;
  assignmentMode?: AssignmentMode;
  /** Template list / detail and create / patch responses only: the assigned DAs' portal User ids. */
  assignedUsers?: string[];
  /** DA-IDs of those Users, where the server could fill them (may be empty). */
  assignedDaIds?: string[];
  /** Absent on list rows. */
  parameters?: Parameter[];
}

export const RESPONSE_TONE: Record<ResponseStatus, PillTone> = { Draft: "slate", Queued: "amber", Synced: "green", Rejected: "red", Conflict: "purple", Declined: "slate" };
export const SURVEY_STATUS_TONE: Record<SurveyStatus, PillTone> = { Open: "green", "Closing soon": "amber", Closed: "slate" };

/** Prompt in the chosen language, falling back to English. */
export const promptIn = (p: Parameter, language: string) => (language === "English" ? p.prompt : p.translations?.[language]?.trim() || p.prompt);

/** Why a farmer cannot respond to a survey again: they answered it, or declined consent for it; null when they can. */
export type FarmerStanding = "answered" | "declined" | null;

/**
 * Where a farmer stands on a survey, by any of their ids (Farmer ID, registry record id). One response per farmer per
 * survey, whatever its consent: a farmer who declined cannot be asked again, so the capture screen stops them before
 * the form, not at submit (DA-675). Declined wins when a farmer is somehow in both lists.
 */
export function farmerStanding(task: Pick<SurveyTask, "answered" | "declined"> | null | undefined, ids: (string | null | undefined)[]): FarmerStanding {
  const known = ids.filter((id): id is string => !!id);
  if (known.some((id) => task?.declined?.includes(id))) return "declined";
  return known.some((id) => task?.answered?.includes(id)) ? "answered" : null;
}
