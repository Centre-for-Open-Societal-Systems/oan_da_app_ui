import { readCookie } from "@/lib/cookies";

/** Portal languages. `code` is what the backend gets as Accept-Language; `label` is the language's own name, never translated;
 *  `flag` picks the FlagIcon drawn beside it (an SVG: Windows does not draw emoji flags). */
export const LANGUAGES = [
  { code: "en", label: "English", flag: "us" },
  { code: "am", label: "አማርኛ", flag: "et" },
] as const;

export type LanguageFlag = (typeof LANGUAGES)[number]["flag"];

export type LanguageCode = (typeof LANGUAGES)[number]["code"];

export const DEFAULT_LANGUAGE: LanguageCode = "en";

/** Cookie with the chosen language. The /v1 proxy reads it, so every backend call carries the language. */
export const LANGUAGE_COOKIE = "portal_language";

/** `value` when it is a portal language, else the default. */
export function languageOf(value: string | null | undefined): LanguageCode {
  return LANGUAGES.find((l) => l.code === value)?.code ?? DEFAULT_LANGUAGE;
}

const listeners = new Set<() => void>();

export function subscribeLanguage(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function readLanguage(): LanguageCode {
  return languageOf(readCookie(LANGUAGE_COOKIE));
}

/** Keeps the choice for a year and tells the selector to redraw. */
export function saveLanguage(code: LanguageCode): void {
  document.cookie = `${LANGUAGE_COOKIE}=${code}; Path=/; Max-Age=31536000; SameSite=Lax`;
  listeners.forEach((listener) => listener());
}
