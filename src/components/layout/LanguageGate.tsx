"use client";

import { useEffect, useState, type ReactNode } from "react";
import { createTranslator } from "@/lib/i18n/translate";
import { setTranslator } from "@/lib/i18n/runtime";
import type { LanguageCode } from "@/lib/language";

/** The translation sheet of each language other than English, loaded only when that language is chosen. */
const DICTIONARIES: Partial<Record<LanguageCode, () => Promise<{ default: Record<string, string> }>>> = {
  am: () => import("@/lib/i18n/am.json"),
};

/**
 * Shows the portal in the chosen language. English renders straight away. Another language waits for its
 * dictionary, on the server too, so the page is never drawn in English first and then redrawn.
 */
export function LanguageGate({ language, children }: { language: LanguageCode; children: ReactNode }) {
  const load = DICTIONARIES[language];
  const [ready, setReady] = useState(!load);

  useEffect(() => {
    if (!load) return;
    let cancelled = false;
    load()
      .then((sheet) => setTranslator(createTranslator(sheet.default)))
      // Without its dictionary the portal still works, in English.
      .catch(() => setTranslator(null))
      .finally(() => {
        if (!cancelled) setReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [load]);

  return ready ? children : null;
}
