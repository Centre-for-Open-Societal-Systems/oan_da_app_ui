"use client";

import { useCallback } from "react";
import { CODE_ATTRIBUTES, codeName, useCodeLists } from "@/features/codes";

const ATTRIBUTES = [CODE_ATTRIBUTES.specialisation, CODE_ATTRIBUTES.maritalStatus, CODE_ATTRIBUTES.relationship, CODE_ATTRIBUTES.educationLevel] as const;

/**
 * For changeRows: the name of a coded value of a change request (a request carries the codes the screen sent, without
 * their names): a specialisation or a marital status, and inside a list row a family member's relationship or an
 * education record's level. Undefined for any other property, an empty value, and it is the code itself until the
 * list is read.
 */
export function useChangeValueNames(): (property: string, value: unknown) => string | undefined {
  const lists = useCodeLists(ATTRIBUTES);
  // The lists themselves are kept between renders (the record around them is not), so the callback is too.
  const specialisations = lists[CODE_ATTRIBUTES.specialisation];
  const maritalStatuses = lists[CODE_ATTRIBUTES.maritalStatus];
  const relationships = lists[CODE_ATTRIBUTES.relationship];
  const educationLevels = lists[CODE_ATTRIBUTES.educationLevel];
  return useCallback(
    (property, value) => {
      const list = { specialisation: specialisations, marital_status: maritalStatuses, relationship: relationships, education_level: educationLevels }[property];
      return list && typeof value === "string" && value ? codeName(list, value) : undefined;
    },
    [specialisations, maritalStatuses, relationships, educationLevels],
  );
}
