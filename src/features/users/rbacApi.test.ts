import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "@/store/useAuthStore";
import { errorMessage } from "@/lib/api";
import { toPortalRoleFromBackend } from "./api";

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

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  globalThis.sessionStorage = new MemoryStorage();
  globalThis.localStorage = new MemoryStorage();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  useAuthStore.getState().signIn({ id: "Administrator", name: "Administrator", email: "Administrator" }, "Admin", { accessToken: "admin-token", refreshToken: "r", expiresAt: Date.now() + 600_000 });
});

describe("errorMessage", () => {
  it("prefers field errors over a generic message", () => {
    expect(errorMessage({ message: "Validation failed", details: { password: "String should have at least 8 characters" } })).toBe("String should have at least 8 characters");
    expect(errorMessage({ message: "A user with this email address already exists.", details: {} })).toBe("A user with this email address already exists.");
  });
});

describe("toPortalRoleFromBackend", () => {
  it("maps backend role names to portal roles", () => {
    expect(toPortalRoleFromBackend("Development Agent")).toBe("DA");
    expect(toPortalRoleFromBackend("Communications Officer")).toBe("CommsOfficer");
    expect(toPortalRoleFromBackend("Administrator")).toBe("Admin");
    expect(toPortalRoleFromBackend("Guest")).toBeNull();
  });
});
