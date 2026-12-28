"use client";

import { translateText } from "./runtime";

/**
 * A text written in a Server Component. The server does not know the portal's language when it renders, so it
 * hands the English text to the browser, which shows it in the chosen language. (No JSX in this file: it is
 * part of the JSX runtime.)
 */
export function ClientText({ text }: { text: string }): string {
  return translateText(text);
}
