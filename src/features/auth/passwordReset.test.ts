import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";
import { useAuthStore } from "@/store/useAuthStore";
import {
  CHANGE_PASSWORD_PATH,
  FORGOT_PASSWORD_PATH,
  requestPasswordChangeOtp,
  requestPasswordOtp,
  VERIFY_CHANGE_PASSWORD_PATH,
  VERIFY_PASSWORD_OTP_PATH,
  verifyOtpAndResetPassword,
  verifyPasswordChange,
} from "./passwordReset";

// Minimal in-memory Storage so the persisted store runs under Node.
class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() { return this.map.size; }
  clear() { this.map.clear(); }
  getItem(k: string) { return this.map.get(k) ?? null; }
  key(i: number) { return [...this.map.keys()][i] ?? null; }
  removeItem(k: string) { this.map.delete(k); }
  setItem(k: string, v: string) { this.map.set(k, String(v)); }
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const fetchMock = vi.fn<typeof fetch>();

// The success bodies of da_services/api/v1/password_reset.py.
const OTP_SENT = { status: "success", message: "OTP sent to +251911****44.", data: { destination: "+251911****44" } };
const DONE = { status: "success", message: "Password updated.", data: {} };
const failure = (code: string, message: string) => ({ status: "error", message, code, details: {} });

/** What the n-th fetch sent: URL, method, JSON body and Authorization header. */
function sent(n = 0) {
  const [url, init] = fetchMock.mock.calls[n];
  return {
    url,
    method: init?.method,
    body: JSON.parse(init?.body as string),
    authorization: new Headers(init?.headers).get("Authorization"),
  };
}

beforeEach(() => {
  globalThis.sessionStorage = new MemoryStorage();
  globalThis.localStorage = new MemoryStorage();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  useAuthStore.getState().signIn({ id: "u", name: "u", email: "u" }, "DA", { accessToken: "access-0", refreshToken: "refresh-0", expiresAt: Date.now() + 600_000 });
});

describe("forgot password", () => {
  it("POSTs the trimmed username to /password/forgot, without a token, and returns data.destination", async () => {
    fetchMock.mockResolvedValueOnce(json(200, OTP_SENT));

    await expect(requestPasswordOtp("  agent1 ")).resolves.toBe("+251911****44");

    expect(sent()).toEqual({ url: `/v1${FORGOT_PASSWORD_PATH}`, method: "POST", body: { username: "agent1" }, authorization: null });
  });

  it("POSTs username, otp and new_password to /password/verify", async () => {
    fetchMock.mockResolvedValueOnce(json(200, DONE));

    await verifyOtpAndResetPassword(" agent1 ", " 000000 ", "N3w-secret");

    expect(sent()).toEqual({
      url: `/v1${VERIFY_PASSWORD_OTP_PATH}`,
      method: "POST",
      body: { username: "agent1", otp: "000000", new_password: "N3w-secret" },
      authorization: null,
    });
  });
});

describe("change password", () => {
  it("POSTs old_password and new_password to /password/change with the session token and returns data.destination", async () => {
    fetchMock.mockResolvedValueOnce(json(200, OTP_SENT));

    await expect(requestPasswordChangeOtp("Old-secret1", "N3w-secret")).resolves.toBe("+251911****44");

    expect(sent()).toEqual({
      url: `/v1${CHANGE_PASSWORD_PATH}`,
      method: "POST",
      body: { old_password: "Old-secret1", new_password: "N3w-secret" },
      authorization: "Bearer access-0",
    });
  });

  it("sends only { otp } to /password/change/verify", async () => {
    fetchMock.mockResolvedValueOnce(json(200, DONE));

    await verifyPasswordChange(" 000000 ");

    expect(sent()).toEqual({ url: `/v1${VERIFY_CHANGE_PASSWORD_PATH}`, method: "POST", body: { otp: "000000" }, authorization: "Bearer access-0" });
  });
});

describe("errors", () => {
  it.each([
    ["forgot", () => requestPasswordOtp("nobody"), 404, "USER_NOT_FOUND", "User not found"],
    ["verify", () => verifyOtpAndResetPassword("agent1", "123456", "N3w-secret"), 400, "INVALID_OTP", "Invalid or expired OTP"],
    ["change", () => requestPasswordChangeOtp("wrong", "N3w-secret"), 400, "WRONG_PASSWORD", "Old password is incorrect"],
    ["change/verify", () => verifyPasswordChange("123456"), 503, "SERVICE_UNAVAILABLE", "Password reset is unavailable. Try again shortly."],
  ])("%s passes the backend's ApiError through unchanged", async (_, call, status, code, message) => {
    fetchMock.mockResolvedValueOnce(json(status, failure(code, message)));

    const err = await call().then(() => null, (e: unknown) => e);

    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status, code, message });
  });

  it("a wrong current password (400) neither refreshes the token nor signs the user out", async () => {
    fetchMock.mockResolvedValueOnce(json(400, failure("WRONG_PASSWORD", "Old password is incorrect")));

    await expect(requestPasswordChangeOtp("wrong", "N3w-secret")).rejects.toBeInstanceOf(ApiError);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
  });
});
