import { ApiError } from "./api";

// Shared by the forgot-password and change-password forms. They live in app/ and components/,
// which cannot import a feature, so these sit in lib/.

/** Shortest new password the forms accept. The Keycloak password policy may ask for more. */
export const MIN_PASSWORD_LENGTH = 8;

/** A one-time code is 6 digits. */
export const OTP_PATTERN = /^\d{6}$/;

/**
 * Seconds before "Resend code" is enabled: the backend's default OTP Resend Seconds. A resend
 * inside the backend's window is still answered; it keeps the code already sent.
 */
export const OTP_RESEND_SECONDS = 60;

/** The text to show for a failed request: the backend's message, or a generic one. */
export function requestErrorMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : "Something went wrong. Please try again.";
}
