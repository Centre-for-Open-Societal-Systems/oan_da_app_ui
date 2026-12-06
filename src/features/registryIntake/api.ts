import { authRequest } from "@/features/auth";
import { ApiError } from "@/lib/api";

// A registry intake form by name, through DA Services (docs/registry-intake-form-integration.md in the backend repo).
// One staff call per route, with the form's host and ids from DA Services Settings:
//   GET  /registry_intake_form?form_name=          the staff render_intake_form payload, unchanged
//   POST /registry_intake_form                     one section into a draft
//   POST /registry_intake_form/finalize            the draft goes for approval
//   GET  /registry_intake_form/search              the form's own register, searched by text
//   GET  /registry_intake_form/section_records     the rows one record of it has on a register of the form
// authRequest attaches the Bearer token and CSRF value, which DA Services forwards to the registry's staff host.

const PATH = "/da-services/registry_intake_form";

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
  /** Null opens a draft; every later section sends the id the first save returned. */
  submission_id: string | null;
  section_id: string;
  section_register_id: string;
  section_payload: Record<string, unknown>[];
}

export async function fetchRegistryIntakeForm(formName: string): Promise<ApiRegistryIntakeForm> {
  const query = new URLSearchParams({ form_name: formName });
  return (await authRequest<{ data: ApiRegistryIntakeForm }>(`${PATH}?${query}`)).data;
}

export async function saveRegistryIntakeSection(body: IntakeSectionSave): Promise<ApiIntakeSubmission> {
  return (await authRequest<{ data: ApiIntakeSubmission }>(PATH, { method: "POST", body })).data;
}

export async function finalizeRegistryIntake(formName: string, submissionId: string): Promise<ApiIntakeSubmission> {
  const body = { form_name: formName, submission_id: submissionId };
  return (await authRequest<{ data: ApiIntakeSubmission }>(`${PATH}/finalize`, { method: "POST", body })).data;
}

/** One row of the registry as the staff host sends it: the register's own columns. */
export type ApiRegistryRow = Record<string, unknown>;

/** The first 100 hits of the form's own register for a text. A hit carries internal_record_id and display_fields, not the row. */
export async function searchRegistryRegister(formName: string, searchText: string): Promise<ApiRegistryRow[]> {
  const query = new URLSearchParams({ form_name: formName, search_text: searchText });
  return (await authRequest<{ data: ApiRegistryRow[] | null }>(`${PATH}/search?${query}`)).data ?? [];
}

/** The rows a record of the form's own register (a search hit's internal_record_id) has on one register of the form. */
export async function fetchRegistrySectionRecords(formName: string, subjectRecordId: string, sectionRegisterId: string): Promise<ApiRegistryRow[]> {
  const query = new URLSearchParams({ form_name: formName, subject_record_id: subjectRecordId, section_register_id: sectionRegisterId });
  return (await authRequest<{ data: ApiRegistryRow[] | null }>(`${PATH}/section_records?${query}`)).data ?? [];
}

/** The text to show for a failed call. A 502's message is the registry's own refusal, which names what it rejected. */
export function describeRegistryIntakeError(err: unknown): string {
  if (!(err instanceof ApiError)) return err instanceof Error ? err.message : "Could not reach the registry.";
  switch (err.status) {
    case 401: return "Your session has ended. Please sign in again.";
    case 500: return err.message || "The registry form is not configured. Contact your administrator.";
    case 503:
    case 504: return "Registry unavailable, try again.";
    default: return err.message;
  }
}
