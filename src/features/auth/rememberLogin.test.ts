import { beforeEach, describe, expect, it } from "vitest";
import { rememberedEmail, savedBrowserCredential, setRememberedEmail } from "./rememberLogin";

// Minimal in-memory Storage so the module runs under Node.
class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() { return this.map.size; }
  clear() { this.map.clear(); }
  getItem(k: string) { return this.map.get(k) ?? null; }
  key(i: number) { return [...this.map.keys()][i] ?? null; }
  removeItem(k: string) { this.map.delete(k); }
  setItem(k: string, v: string) { this.map.set(k, String(v)); }
}

beforeEach(() => {
  globalThis.localStorage = new MemoryStorage();
});

describe("remembered email", () => {
  it("keeps the trimmed email for the next sign-in and forgets it when remember is off", () => {
    expect(rememberedEmail()).toBeNull();
    setRememberedEmail("  sup@moa.gov.et ");
    expect(rememberedEmail()).toBe("sup@moa.gov.et");
    setRememberedEmail(null);
    expect(rememberedEmail()).toBeNull();
  });

  it("never stores the password", () => {
    setRememberedEmail("sup@moa.gov.et");
    expect([...Array(localStorage.length).keys()].map((i) => localStorage.getItem(localStorage.key(i)!))).toEqual(["sup@moa.gov.et"]);
  });
});

describe("savedBrowserCredential", () => {
  it("is null where the browser has no Credential Management API", async () => {
    await expect(savedBrowserCredential()).resolves.toBeNull();
  });
});
