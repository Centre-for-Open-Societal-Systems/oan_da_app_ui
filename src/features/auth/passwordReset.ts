import { apiPost } from "@/lib/api";
import { authRequest } from "./session";

// Forgot / change password for Keycloak (IAM) portal users. The backend issues a 6-digit OTP for
// the user's mobile and, once verified, sets the new password in Keycloak. The Keycloak realm is
// set on the backend (DA Services Settings), so no login key is sent. Until SMS is integrated the
// backend answers 503 unless its fixed OTP (000000, development only) is on.
export const FORGOT_PASSWORD_PATH = "/da-services/password/forgot";
export const VERIFY_PASSWORD_OTP_PATH = "/da-services/password/verify";
export const CHANGE_PASSWORD_PATH = "/da-services/password/change";
export const VERIFY_CHANGE_PASSWORD_PATH = "/da-services/password/change/verify";

/**
 * POST /password/forgot. Returns the masked mobile number the OTP is for. An unknown
 * username (404 USER_NOT_FOUND) or one with no mobile (400 NO_MOBILE) comes back as ApiError;
 * the forgot-password form shows those like a success, so it does not reveal which accounts exist.
 */
export async function requestPasswordOtp(username: string): Promise<string> {
  const { data } = await apiPost<{ data: { destination: string } }>(FORGOT_PASSWORD_PATH, { username: username.trim() });
  return data.destination;
}

/** POST /password/verify. A wrong/expired OTP or a refused password comes back as ApiError (400). */
export async function verifyOtpAndResetPassword(username: string, otp: string, newPassword: string): Promise<void> {
  await apiPost(VERIFY_PASSWORD_OTP_PATH, {
    username: username.trim(),
    otp: otp.trim(),
    new_password: newPassword,
  });
}

/**
 * Signed in: POST /password/change. The backend checks the old password against Keycloak, keeps
 * the new one until the OTP is verified, and returns the masked mobile number the OTP is for.
 * A wrong old password is ApiError 400.
 */
export async function requestPasswordChangeOtp(oldPassword: string, newPassword: string): Promise<string> {
  const { data } = await authRequest<{ data: { destination: string } }>(CHANGE_PASSWORD_PATH, {
    method: "POST",
    body: { old_password: oldPassword, new_password: newPassword },
  });
  return data.destination;
}

/**
 * Signed in: POST /password/change/verify. Sets the password given to /password/change; the new
 * password is not sent again. A wrong/expired OTP or a refused password is ApiError 400.
 */
export async function verifyPasswordChange(otp: string): Promise<void> {
  await authRequest(VERIFY_CHANGE_PASSWORD_PATH, { method: "POST", body: { otp: otp.trim() } });
}
