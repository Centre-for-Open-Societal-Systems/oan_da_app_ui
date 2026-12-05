/**
 * "Remember me" on the sign-in form. The email (or username) is kept in this browser so the form opens with it filled
 * in. The password is never stored by the app: it goes to the browser's own password manager (Credential Management
 * API, Chrome and Edge), which offers to save it and hands it back on the next visit. Other browsers still save it
 * through the form's autocomplete="username" / "current-password" fields.
 */

const STORAGE_KEY = "oan-remembered-login";

/** The email remembered on this browser, or null. */
export function rememberedEmail(): string | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value && value.trim() ? value : null;
  } catch {
    return null;
  }
}

/** Keeps the email for the next sign-in (remember on), or forgets it (remember off). */
export function setRememberedEmail(email: string | null): void {
  try {
    if (email && email.trim()) localStorage.setItem(STORAGE_KEY, email.trim());
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage blocked (private window): the form simply opens empty next time.
  }
}

type PasswordCredentialInit = { id: string; password: string; name?: string };
type PasswordCredentialLike = Credential & { id: string; password?: string };

/** The browser's PasswordCredential constructor, where it has one (Chromium). */
function passwordCredentialClass(): (new (init: PasswordCredentialInit) => Credential) | null {
  const ctor = (globalThis as { PasswordCredential?: new (init: PasswordCredentialInit) => Credential }).PasswordCredential;
  return typeof ctor === "function" && typeof navigator !== "undefined" && !!navigator.credentials ? ctor : null;
}

/** After a successful sign-in with "Remember me": asks the browser to save the email and password. Best effort. */
export async function storeBrowserCredential(email: string, password: string, name?: string): Promise<void> {
  const Ctor = passwordCredentialClass();
  if (!Ctor || !email || !password) return;
  try {
    await navigator.credentials.store(new Ctor({ id: email, password, ...(name ? { name } : {}) }));
  } catch {
    // The user declined, or the browser does not allow it here: nothing to do.
  }
}

/**
 * The email and password the browser saved for this site; null when it has none or the user dismisses the prompt.
 * Always through the browser's account chooser (mediation "required"), never silently: on a shared device the next
 * person must not get the previous user's password filled in.
 */
export async function savedBrowserCredential(): Promise<{ email: string; password: string } | null> {
  if (!passwordCredentialClass()) return null;
  try {
    const cred = (await navigator.credentials.get({ password: true, mediation: "required" } as CredentialRequestOptions)) as PasswordCredentialLike | null;
    return cred?.id && cred.password ? { email: cred.id, password: cred.password } : null;
  } catch {
    return null;
  }
}

/** "Remember me" off, and on sign-out: the browser must no longer hand the saved password back without asking. */
export { forgetBrowserCredential } from "@/lib/browserCredential";
