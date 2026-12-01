import { apiPost } from "@/lib/api";
import { authRequest } from "./session";

// Forgot / change password for Keycloak (IAM) portal users. The backend issues a 6-digit OTP for
// the user's mobile (valid 5 minutes; fixed 000000 until SMS is integrated) and, once verified,
// sets the new password in Keycloak.
export const FORGOT_PASSWORD_PATH = "/da-services/password/forgot";
export const VERIFY_PASSWORD_OTP_PATH = "/da-services/password/verify";
export const CHANGE_PASSWORD_PATH = "/da-services/password/change";
export const VERIFY_CHANGE_PASSWORD_PATH = "/da-services/password/change/verify";

/** Login key of the IAM option, as sent to /sso/login. */
const IAM_LOGIN_KEY = process.env.NEXT_PUBLIC_IAM_LOGIN_KEY || "agent";

/**
 * POST /password/forgot. Returns the masked mobile number the OTP is for. An unknown
 * username (404 USER_NOT_FOUND) or one with no mobile (400 NO_MOBILE) comes back as ApiError.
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
    key: IAM_LOGIN_KEY,
  });
}

/**
 * Signed in: POST /password/change. The backend checks the old password against Keycloak and
 * returns the masked mobile number the OTP is for. A wrong old password is ApiError 400.
 */
export async function requestPasswordChangeOtp(oldPassword: string, newPassword: string): Promise<string> {
  const { data } = await authRequest<{ data: { destination: string } }>(CHANGE_PASSWORD_PATH, {
    method: "POST",
    body: { old_password: oldPassword, new_password: newPassword, key: IAM_LOGIN_KEY },
  });
  return data.destination;
}

/** Signed in: POST /password/change/verify. A wrong/expired OTP or a refused password is ApiError 400. */
export async function verifyPasswordChange(otp: string, newPassword: string): Promise<void> {
  await authRequest(VERIFY_CHANGE_PASSWORD_PATH, {
    method: "POST",
    body: { otp: otp.trim(), new_password: newPassword, key: IAM_LOGIN_KEY },
  });
}
