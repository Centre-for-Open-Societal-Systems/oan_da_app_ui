"use client";

import { useCallback } from "react";
import { CODE_ATTRIBUTES, codeName, useCodeLists } from "@/features/codes";

const ATTRIBUTES = [CODE_ATTRIBUTES.specialisation, CODE_ATTRIBUTES.maritalStatus] as const;

/**
 * For changeRows: the name of a coded value of a change request (a request carries the codes the screen sent, without
 * their names): a specialisation or a marital status. Undefined for any other property, an empty value, and it is the
 * code itself until the list is read.
 */
export function useChangeValueNames(): (property: string, value: unknown) => string | undefined {
  const lists = useCodeLists(ATTRIBUTES);
  // The lists themselves are kept between renders (the record around them is not), so the callback is too.
  const specialisations = lists[CODE_ATTRIBUTES.specialisation];
  const maritalStatuses = lists[CODE_ATTRIBUTES.maritalStatus];
  return useCallback(
    (property, value) => {
      const list = property === "specialisation" ? specialisations : property === "marital_status" ? maritalStatuses : null;
      return list && typeof value === "string" && value ? codeName(list, value) : undefined;
    },
    [specialisations, maritalStatuses],
  );
}
