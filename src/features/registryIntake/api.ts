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
