import { authRequest } from "@/features/auth";
import { ApiError } from "@/lib/api";

// A registry intake form, through DA Services (docs/registry-intake-form-integration.md in the backend repo).
// One staff call per route, with the form's host from DA Services Settings:
//   GET  /get_all_intake_forms?form_name=          the intake forms of a survey (livestock, cropsown): one or several
//   GET  /registry_intake_form?form_id=&form_name= the staff render_intake_form payload of one of them, unchanged
//   POST /registry_intake_form                     one section into a draft
//   POST /registry_intake_form/finalize            the draft goes for approval
//   GET  /registry_intake_form/search              the form's own register, searched by text (a Farmer ID)
//   GET  /registry_intake_form/section_records     the rows one record of it has on a register of the form
// authRequest attaches the Bearer token and CSRF value, which DA Services forwards to the registry's staff host.

const PATH = "/da-services/registry_intake_form";

/** One intake form of a survey (GET /get_all_intake_forms): the user picks one by `form_description` when there are several. */
export interface ApiIntakeFormOption {
  form_id: string;
  form_description: string | null;
  form_mnemonic?: string | null;
  register_id?: string | null;
  register_mnemonic?: string | null;
  number_of_verifications?: number | null;
  used_only_in_ingestion_pipeline?: boolean | null;
}

export interface ApiRegistryIntakeForm {
  form_name: string;
  register_id: string;
  form_id: string;
  /** The staff payload as it is: tabs → sections → section_ui_schema. Read with readIntakeForm. */
  intake_form: unknown;
}

/** The staff save / finalize payload. Only what the portal reads is typed. */
export interface ApiIntakeSubmission {
  submission_id: string;
  application_reference?: string | null;
  section_payloads?: { section_id?: string; section_register_id?: string; records?: Record<string, unknown>[] }[] | null;
}

export interface IntakeSectionSave {
  form_name: string;
  /** The intake form picked (GET /get_all_intake_forms), sent beside form_name. */
  form_id: string;
  /** Null opens a draft; every later section sends the id the first save returned. */
  submission_id: string | null;
  section_id: string;
  section_register_id: string;
  section_payload: Record<string, unknown>[];
}

/** GET /get_all_intake_forms?form_name=: the intake forms of a survey; rows without a form_id are left out. */
export async function listIntakeForms(formName: string): Promise<ApiIntakeFormOption[]> {
  const query = new URLSearchParams({ form_name: formName });
  const data = (await authRequest<{ data: ApiIntakeFormOption[] | null }>(`/da-services/get_all_intake_forms?${query}`)).data;
  return (data ?? []).filter((f) => !!f?.form_id);
}

/** GET /registry_intake_form?form_id=&form_name=: the form picked from GET /get_all_intake_forms, of the survey `formName`. */
export async function fetchRegistryIntakeForm(formName: string, formId: string): Promise<ApiRegistryIntakeForm> {
  const query = new URLSearchParams({ form_id: formId, form_name: formName });
  return (await authRequest<{ data: ApiRegistryIntakeForm }>(`${PATH}?${query}`)).data;
}

export async function saveRegistryIntakeSection(body: IntakeSectionSave): Promise<ApiIntakeSubmission> {
  return (await authRequest<{ data: ApiIntakeSubmission }>(PATH, { method: "POST", body })).data;
}

/** One record of the form's register (GET /registry_intake_form/search): its id, and its fields as display_fields. */
export interface ApiIntakeRecord {
  internal_record_id: string;
  record_name?: string | null;
  display_fields?: { field_name: string; value: unknown }[] | null;
  [key: string]: unknown;
}

/** GET /registry_intake_form/search?form_name=&search_text=: the records of the form's register the text finds (first 50). */
export async function searchRegistryIntake(formName: string, searchText: string): Promise<ApiIntakeRecord[]> {
  const query = new URLSearchParams({ form_name: formName, search_text: searchText });
  const data = (await authRequest<{ data: ApiIntakeRecord[] | null }>(`${PATH}/search?${query}`)).data;
  return Array.isArray(data) ? data : [];
}

/**
 * GET /registry_intake_form/section_records?form_name=&record_id=&section_register_id=: the rows record `recordId` has on
 * register `sectionRegisterId`: its own row when that is the form's register, else its rows of that list section.
 */
export async function fetchSectionRecords(formName: string, recordId: string, sectionRegisterId: string): Promise<Record<string, unknown>[]> {
  const query = new URLSearchParams({ form_name: formName, record_id: recordId, section_register_id: sectionRegisterId });
  const data = (await authRequest<{ data: Record<string, unknown>[] | null }>(`${PATH}/section_records?${query}`)).data;
  return Array.isArray(data) ? data : [];
}

export async function finalizeRegistryIntake(formName: string, formId: string, submissionId: string): Promise<ApiIntakeSubmission> {
  const body = { form_name: formName, form_id: formId, submission_id: submissionId };
  return (await authRequest<{ data: ApiIntakeSubmission }>(`${PATH}/finalize`, { method: "POST", body })).data;
}

/**
 * The text to show for a failed call. The route's own messages are fixed per status; when the registry refused the
 * rows and said why, that reason comes beside the message (details.registry_message) and is what the user needs.
 */
export function describeRegistryIntakeError(err: unknown): string {
  if (!(err instanceof ApiError)) return err instanceof Error ? err.message : "Could not reach the registry.";
  const reason = err.details?.registry_message?.trim();
  switch (err.status) {
    case 401: return "Your session has ended. Please sign in again.";
    // No access to this registry: the portal session itself is still good.
    case 403: return "You do not have access to this registry. Contact your administrator.";
    case 500: return "The registry form is not configured. Contact your administrator.";
    case 502: return reason ? `The registry did not accept the form: ${reason}` : err.message;
    case 503:
    case 504: return "Registry unavailable, try again.";
    default: return err.message;
  }
}
