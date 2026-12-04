import { useEffect, useState } from "react";
import { codeList, loadCodeList, type CodeAttribute, type CodeValue } from "./codeLists";

/**
 * The code lists of these attributes, each empty until it is read (one call per attribute, cached for the page).
 * A list that cannot be read stays empty, so a lookup falls back to the code.
 */
export function useCodeLists<A extends CodeAttribute>(attributes: readonly A[]): Record<A, CodeValue[]> {
  const key = [...new Set(attributes)].sort().join(",");
  const [, setRead] = useState("");

  useEffect(() => {
    if (!key) return;
    let live = true;
    void Promise.all((key.split(",") as A[]).map(loadCodeList)).then(() => {
      if (live) setRead(key);
    });
    return () => {
      live = false;
    };
  }, [key]);

  return Object.fromEntries(attributes.map((a) => [a, codeList(a)])) as Record<A, CodeValue[]>;
}
