import { useCallback } from "react";
import { CODE_ATTRIBUTES, codeName, loadCodeList, useCodeLists, type CodeValue } from "@/features/codes";

// A DA's education tier and specialisation come as Master Data codes (DA_EDUCATION_LEVEL, DA_SPECIALISATION). Every
// screen that shows an agent names them here. Not inside apiAgentToAgent: it runs when the row arrives, which can be
// before the code lists are read, and the row is named again once they are.

const AGENT_CODE_ATTRIBUTES = [CODE_ATTRIBUTES.educationLevel, CODE_ATTRIBUTES.specialisation] as const;

/** The code lists that name an agent's coded fields. */
export interface AgentCodeLists {
  educationLevel: CodeValue[];
  specialisation: CodeValue[];
}

/** The coded fields an agent row may carry: the portal's Agent has both, a my-team row the specialisation. */
interface CodedAgentFields {
  educationTier?: string | null;
  specialisation?: string | null;
}

/** `agent` with its coded fields as names; a code a list does not hold, or an unread list, leaves the value as it is. */
export function nameAgentCodes<T extends CodedAgentFields>(agent: T, lists: AgentCodeLists): T {
  const named: CodedAgentFields = {};
  if (agent.educationTier) named.educationTier = codeName(lists.educationLevel, agent.educationTier);
  if (agent.specialisation) named.specialisation = codeName(lists.specialisation, agent.specialisation);
  return { ...agent, ...named };
}

/** Reads the lists that name an agent's coded fields, for code outside a component. Never throws: an unread list is empty. */
export async function loadAgentCodeLists(): Promise<AgentCodeLists> {
  const [educationLevel, specialisation] = await Promise.all(AGENT_CODE_ATTRIBUTES.map(loadCodeList));
  return { educationLevel, specialisation };
}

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
  };
}
