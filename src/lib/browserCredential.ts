/**
 * Tells the browser's password manager (Credential Management API) not to hand the saved password back without asking.
 * Called when "Remember me" is turned off and on every sign-out, so on a shared device the next person is never
 * signed in with the previous user's password. Lives in lib so the auth store can call it on logout.
 */
export function forgetBrowserCredential(): void {
  if (typeof navigator === "undefined") return;
  // Not supported, or refused by the browser: nothing to forget.
  navigator.credentials?.preventSilentAccess?.().catch(() => undefined);
}
