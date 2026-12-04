import { CODE_ATTRIBUTES, codeName, loadCodeList, type CodeValue } from "@/features/codes";

// A DA's education tier and specialisation come as Master Data codes (DA_EDUCATION_LEVEL, DA_SPECIALISATION). Every
// screen that shows an agent names them here. Not inside apiAgentToAgent: it runs when the row arrives, which can be
// before the code lists are read, and the row is named again once they are.

export const AGENT_CODE_ATTRIBUTES = [CODE_ATTRIBUTES.educationLevel, CODE_ATTRIBUTES.specialisation] as const;

/** The code lists that name an agent's coded fields. */
export interface AgentCodeLists {
  educationLevel: CodeValue[];
  specialisation: CodeValue[];
}

/** The coded fields an agent row may carry: the portal's Agent has both, a my-team row the specialisation. */
export interface CodedAgentFields {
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
