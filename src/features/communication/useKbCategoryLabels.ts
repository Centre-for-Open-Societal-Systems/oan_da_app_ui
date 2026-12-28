"use client";

import { useCallback, useEffect, useState } from "react";
import { kbCategoryLabels } from "./knowledgeApi";

/**
 * category_id → label for every KB Category (read once per page and shared). Articles and videos store the category_id
 * (KB-CAT-00001), so their category is shown through this; an id not in the map shows as is. `version` reads it again.
 * The returned function only changes when the labels do, so it can sit in a hook's dependencies.
 */
export function useKbCategoryLabels(version = 0): (categoryId: string | null | undefined) => string {
  const [labels, setLabels] = useState<Record<string, string>>({});
  useEffect(() => {
    let live = true;
    void kbCategoryLabels().then((map) => live && setLabels(map));
    return () => {
      live = false;
    };
  }, [version]);
  return useCallback((categoryId) => (categoryId ? (labels[categoryId] ?? categoryId) : ""), [labels]);
}
