import { describeRegistryIntakeError, finalizeRegistryIntake, saveRegistryIntakeSection, type ApiIntakeSubmission } from "./api";
import type { IntakeCatalogs } from "./catalogs";
import type { IntakeForm } from "./form";
import { buildOwnRecord, buildSectionRecords, type IntakeValues } from "./rules";

/** How far a submit got, so a retry never saves the same section twice. */
export interface IntakeProgress {
  submissionId: string;
  /** The form's own register row, which the rows of every other register are linked to. */
  subjectRecordId?: string;
  reference?: string;
  /** Sections already on the draft. */
  saved: string[];
}

/**
 * A submit that stopped at the registry: at which step (`step`, its title; null when every step was saved and sending
 * the survey for approval failed), after how many saved steps, and the error the call gave.
 */
export class IntakeSubmitError extends Error {
  constructor(
    readonly error: unknown,
    readonly step: string | null,
    readonly saved: number,
  ) {
    super(describeRegistryIntakeError(error));
    this.name = "IntakeSubmitError";
  }
}

/** What the user is told when a submit fails: which step stopped it, why, and that the saved steps are kept. */
export function describeIntakeSubmitError(err: unknown): string {
  if (!(err instanceof IntakeSubmitError)) return describeRegistryIntakeError(err);
  const why = err.message.replace(/\.?$/, ".");
  if (err.step === null) return `Every step was saved, but the survey was not sent for approval. ${why} Your saved steps are kept: submit again to retry.`;
  const kept = err.saved === 0 ? "" : ` The ${err.saved === 1 ? "step" : `${err.saved} steps`} saved before it ${err.saved === 1 ? "is" : "are"} kept and will not be sent again.`;
  return `"${err.step}" was not saved. ${why}${kept}`;
}

/** The internal id of the form's own register row, once a save echoes it. */
function subjectOf(saved: ApiIntakeSubmission, registerId: string): string | undefined {
  for (const section of saved.section_payloads ?? []) {
    if (section.section_register_id !== registerId) continue;
    const id = section.records?.find((r) => r.internal_record_id)?.internal_record_id;
    if (id) return String(id);
  }
  return undefined;
}

/**
 * Sends the form to the registry the way its staff portal does: one save per section that holds something, the form's
 * own register first, then finalize. The one-row sections of the form's own register are parts of one row: each is
 * saved with the whole row and, once the registry has named it, with its id, so the row is updated and never replaced
 * by a part of itself. The other registers link to that row.
 * `values` are worked-out values (deriveValues). `catalogs` are the form's dropdown lists: a dropdown is sent as its
 * get_master_data code. `onProgress` reports each section that went through. A failed save or finalize is thrown as an
 * IntakeSubmitError naming the step.
 */
export async function submitIntake(
  formName: string,
  formId: string,
  form: IntakeForm,
  values: IntakeValues,
  progress: IntakeProgress | null,
  onProgress: (next: IntakeProgress) => void,
  catalogs?: IntakeCatalogs,
): Promise<IntakeProgress> {
  let current = progress;
  const ordered = [...form.sections.filter((s) => s.registerId === form.registerId), ...form.sections.filter((s) => s.registerId !== form.registerId)];
  const own = buildOwnRecord(form, values, catalogs);
  for (const section of ordered) {
    if (current?.saved.includes(section.id)) continue;
    const linked = section.registerId !== form.registerId;
    const part = !linked && !section.isList;
    const records = part
      ? Object.keys(own).length ? [{ ...own, ...(current?.subjectRecordId ? { internal_record_id: current.subjectRecordId } : {}) }] : []
      : buildSectionRecords(form, section, values[section.id] ?? [], current?.subjectRecordId, catalogs);
    if (!records.length) continue;
    if (linked && !current?.subjectRecordId) throw new Error("The registry did not return the main record, so its details cannot be linked. Nothing more was sent.");
    let saved: ApiIntakeSubmission;
    try {
      saved = await saveRegistryIntakeSection({
        form_name: formName,
        form_id: formId,
        submission_id: current?.submissionId ?? null,
        section_id: section.id,
        section_register_id: section.registerId,
        section_payload: records,
      });
    } catch (err) {
      throw new IntakeSubmitError(err, section.title, current?.saved.length ?? 0);
    }
    current = {
      submissionId: saved.submission_id,
      // Each save of the form's own register answers with the id of its row; the newest one is the parent the other
      // registers link to (the registry refuses an earlier one: "not an allowed parent for this submission").
      subjectRecordId: subjectOf(saved, form.registerId) ?? current?.subjectRecordId,
      reference: saved.application_reference ?? current?.reference,
      saved: [...(current?.saved ?? []), section.id],
    };
    onProgress(current);
  }
  if (!current) throw new Error("There is nothing to submit yet.");
  let finalized: ApiIntakeSubmission;
  try {
    finalized = await finalizeRegistryIntake(formName, formId, current.submissionId);
  } catch (err) {
    throw new IntakeSubmitError(err, null, current.saved.length);
  }
  return { ...current, reference: finalized.application_reference ?? current.reference };
}
