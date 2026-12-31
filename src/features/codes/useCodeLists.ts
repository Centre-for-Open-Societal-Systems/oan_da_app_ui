"use client";

import { useCallback, useEffect, useState } from "react";
import { codeList, codeName, isCodeListRead, loadCodeList, type CodeAttribute, type CodeValue } from "./codeLists";

/** Reads the lists of `attributes`; `settled` is the request (attributes and attempt) that has answered. */
function useLoadedCodeLists(attributes: readonly CodeAttribute[]) {
  const key = [...new Set(attributes)].sort((a, b) => a.localeCompare(b)).join(",");
  const [attempt, setAttempt] = useState(0);
  const request = `${key}:${attempt}`;
  const [settled, setSettled] = useState("");

  useEffect(() => {
    if (!key) return;
    let live = true;
    void Promise.all((key.split(",") as CodeAttribute[]).map(loadCodeList)).then(() => {
      if (live) setSettled(request);
    });
    return () => {
      live = false;
    };
    // request stands for key and attempt.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request]);

  return { settled: settled === request, retry: useCallback(() => setAttempt((n) => n + 1), []) };
}

/**
 * The code lists of these attributes, each empty until it is read (one call per attribute, cached for the page).
 * A list that cannot be read stays empty, so a lookup falls back to the code.
 */
export function useCodeLists<A extends CodeAttribute>(attributes: readonly A[]): Record<A, CodeValue[]> {
  useLoadedCodeLists(attributes);
  return Object.fromEntries(attributes.map((a) => [a, codeList(a)])) as Record<A, CodeValue[]>;
}

export type CodeListStatus = "loading" | "ready" | "error";

/** One code list for a dropdown: its values, whether it is read, and `retry` for a list that could not be read. */
export function useCodeList(attribute: CodeAttribute): { values: CodeValue[]; status: CodeListStatus; retry: () => void } {
  const { settled, retry } = useLoadedCodeLists([attribute]);
  const status: CodeListStatus = isCodeListRead(attribute) ? "ready" : settled ? "error" : "loading";
  return { values: codeList(attribute), status, retry };
}

/** The name of a code of `attribute`, for display: the code itself until the list is read or when it is not listed. */
export function useCodeName(attribute: CodeAttribute): (code: string | null | undefined) => string {
  const values = useCodeLists([attribute])[attribute];
  return useCallback((code) => codeName(values, code), [values]);
}
