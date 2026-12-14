import { finalizeRegistryIntake, saveRegistryIntakeSection, type ApiIntakeSubmission } from "./api";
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
 * get_master_data code. `onProgress` reports each section that went through.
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
    const saved = await saveRegistryIntakeSection({
      form_name: formName,
      form_id: formId,
      submission_id: current?.submissionId ?? null,
      section_id: section.id,
      section_register_id: section.registerId,
      section_payload: records,
    });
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
  const finalized = await finalizeRegistryIntake(formName, formId, current.submissionId);
  return { ...current, reference: finalized.application_reference ?? current.reference };
}
