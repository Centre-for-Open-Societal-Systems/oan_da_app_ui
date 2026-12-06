import { ApiError } from "@/lib/api";

// The Livestock Survey form itself is the registry intake form (features/registryIntake). What is left here is the
// error text of the farmer profile's Livestock read (GET /farmers/{id}/livestock).

/** The text to show for a failed Livestock call. A 400's message already names the fields the API rejected. */
export function describeLivestockError(err: unknown): string {
  if (!(err instanceof ApiError)) return err instanceof Error ? err.message : "Could not reach the Livestock service.";
  switch (err.status) {
    case 401: return "Your session has ended. Please sign in again.";
    case 403: return err.message && !/^forbidden$/i.test(err.message) ? err.message : "You do not have access to this farmer.";
    case 404: return "Farmer or submission not found.";
    case 502:
    case 503:
    case 504: return "Registry unavailable, try again.";
    default: return err.message;
  }
}
