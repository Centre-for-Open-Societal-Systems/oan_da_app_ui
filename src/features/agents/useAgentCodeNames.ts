"use client";

import { useCallback } from "react";
import { CODE_ATTRIBUTES, codeName, useCodeLists } from "@/features/codes";
import { AGENT_CODE_ATTRIBUTES, nameAgentCodes, type CodedAgentFields } from "./codeNames";

/**
 * For a component that shows agents: `nameAgent` names a row's coded fields, `specialisationName` one specialisation
 * code (a filter option). Both change once the lists are read, so a memo that uses them names its rows again.
 */
export function useAgentCodeNames() {
  const lists = useCodeLists(AGENT_CODE_ATTRIBUTES);
  const educationLevel = lists[CODE_ATTRIBUTES.educationLevel];
  const specialisation = lists[CODE_ATTRIBUTES.specialisation];
  return {
    nameAgent: useCallback(<T extends CodedAgentFields>(agent: T): T => nameAgentCodes(agent, { educationLevel, specialisation }), [educationLevel, specialisation]),
    specialisationName: useCallback((code: string | null | undefined) => codeName(specialisation, code), [specialisation]),
    /** Every specialisation of the Master Data list (the filter's options), empty until it is read. */
    specialisations: specialisation ?? [],
  };
}
