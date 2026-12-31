import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "@/store/useAuthStore";
import { authRequest } from "./session";
import { IAM_SESSION, ROLE_UNKNOWN_MESSAGE, beginKeycloakLogin, completeKeycloakLogin, requireRole, roleFromNames, tokenClaims } from "./keycloak";

// Minimal in-memory Storage so the persisted auth store runs under Node.
class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() { return this.map.size; }
  clear() { this.map.clear(); }
  getItem(k: string) { return this.map.get(k) ?? null; }
  key(i: number) { return [...this.map.keys()][i] ?? null; }
  removeItem(k: string) { this.map.delete(k); }
  setItem(k: string, v: string) { this.map.set(k, String(v)); }
}

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
const claims = { name: "DA Agent", email: "da-agent@services.com", resource_access: { "da-client": { roles: ["DA_Development_Agent"] } } };
const TOKEN = `h.${b64(claims)}.s`;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const fetchMock = vi.fn<typeof fetch>();
const ME = { data: { user: { id: "u1", name: "Da Agent", email: "da@x.com" }, role: "DA", roles: ["Development Agent"], designation: "agent", country: null, region: null, zone: null, woreda: { id: "ET010108", name: "Shire" }, kebele: { id: "ET01010805", name: "Lekatit" }, menu: [] } };

beforeEach(() => {
  globalThis.sessionStorage = new MemoryStorage();
  globalThis.localStorage = new MemoryStorage();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  useAuthStore.setState({ user: null, isAuthenticated: false, tokens: null, profile: null, role: "Supervisor", sessionExpired: false });
});

const headersOf = (call: number) => (fetchMock.mock.calls[call][1]?.headers ?? {}) as Record<string, string>;

describe("roles", () => {
  it("maps token or IAM role names onto a portal role", () => {
    expect(tokenClaims(TOKEN)?.email).toBe("da-agent@services.com");
    expect(roleFromNames(["Development Agent", "OAN Administrator"])).toBe("Admin");
    // No portal role is no role (DA-544): an Executive or Supervisor is never signed in as a DA by default.
    expect(roleFromNames([])).toBeNull();
    expect(roleFromNames(["Sales User"])).toBeNull();
    expect(requireRole("Executive")).toBe("Executive");
    expect(() => requireRole(null)).toThrow(ROLE_UNKNOWN_MESSAGE);
    expect(tokenClaims("not-a-jwt")).toBeNull();
  });
});

describe("completeKeycloakLogin", () => {
  it("asks /da-services/me with the IAM cookies (no token in the page) and keeps only the IAM marker", async () => {
    fetchMock.mockResolvedValueOnce(json(ME));
    sessionStorage.setItem("oan-iam-login-state", "s1");

    const result = await completeKeycloakLogin(new URLSearchParams({ state: "s1" }));
    expect(result.role).toBe("DA");
    expect(result.profile?.location?.woreda?.id).toBe("ET010108");
    expect(result.tokens).toEqual(IAM_SESSION);
    expect(fetchMock.mock.calls[0][0]).toBe("/v1/da-services/me");
    expect(headersOf(0).Authorization).toBeUndefined();
  });

  it("falls back to IAM's /auth/me when the API does not place the user", async () => {
    fetchMock
      .mockResolvedValueOnce(json({ message: "User holds no DA Services role" }, 403))
      .mockResolvedValueOnce(json({ data: { user: "iam-user", first_name: "DA", last_name: "Agent", login_email: "da-agent@services.com", login_option: "agent", roles: ["Development Agent"] } }));
    sessionStorage.setItem("oan-iam-login-state", "s1");

    const result = await completeKeycloakLogin(new URLSearchParams({ state: "s1" }));
    expect(result).toMatchObject({ user: { id: "iam-user", name: "DA Agent", email: "da-agent@services.com" }, role: "DA", tokens: IAM_SESSION });
    expect(fetchMock.mock.calls[1][0]).toBe("/v1/auth/me");
  });

  it("fails with a 401 when no IAM cookie reached the portal", async () => {
    fetchMock.mockResolvedValueOnce(json({ message: "Authentication failed" }, 401));
    sessionStorage.setItem("oan-iam-login-state", "s1");
    await expect(completeKeycloakLogin()).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("refuses a callback whose state differs, or one this tab never started", async () => {
    sessionStorage.setItem("oan-iam-login-state", "s1");
    await expect(completeKeycloakLogin(new URLSearchParams({ state: "forged" }))).rejects.toMatchObject({ status: 400 });
    await expect(completeKeycloakLogin()).rejects.toMatchObject({ status: 400 });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("an IAM session", () => {
  const signedIn = () => useAuthStore.getState().signIn({ id: "u", name: "u", email: "u" }, "DA", IAM_SESSION);

  it("calls the API without a token of its own: the proxy sends IAM's cookies as the Bearer", async () => {
    signedIn();
    fetchMock.mockResolvedValueOnce(json({ ok: true }));
    await expect(authRequest("/da-services/farmers")).resolves.toEqual({ ok: true });
    expect(fetchMock.mock.calls[0][0]).toBe("/v1/da-services/farmers");
    expect(headersOf(0).Authorization).toBeUndefined();
  });

  it("ends when the API still answers 401 (the proxy could not renew it)", async () => {
    signedIn();
    fetchMock.mockResolvedValueOnce(json({ message: "Authentication failed" }, 401));
    await expect(authRequest("/da-services/farmers")).rejects.toMatchObject({ status: 401 });
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAuthStore.getState().sessionExpired).toBe(true);
  });

  it("keeps the session on other errors", async () => {
    signedIn();
    fetchMock.mockResolvedValueOnce(json({ message: "Registry unavailable" }, 503));
    await expect(authRequest("/da-services/farmers")).rejects.toMatchObject({ status: 503 });
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
  });
});

describe("beginKeycloakLogin", () => {
  it("asks IAM for the Keycloak address, keeps its state and opens it with prompt=login", async () => {
    const KC = "https://keycloak.development.oanstaging.com/realms/staff/protocol/openid-connect";
    const location = { hostname: "da-portal.development.oanstaging.com", origin: "https://da-portal.development.oanstaging.com", assign: vi.fn() };
    vi.stubGlobal("window", { location });
    fetchMock.mockResolvedValueOnce(json({ data: { redirect_url: `${KC}/auth?response_type=code&state=s1&client_id=staff-portal` } }));

    await beginKeycloakLogin();
    expect(fetchMock.mock.calls[0][0]).toBe("/v1/auth/iam/login");
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({ return_url: "https://da-portal.development.oanstaging.com/auth/callback" });
    const url = new URL(location.assign.mock.calls[0][0] as string);
    expect(url.searchParams.get("client_id")).toBe("staff-portal");
    expect(url.searchParams.get("prompt")).toBe("login");
    expect(sessionStorage.getItem("oan-iam-login-state")).toBe("s1");
  });
});
