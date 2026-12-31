import { mapWithLimit } from "@/lib/async";
import { logFailedRequest } from "@/lib/devLog";
import { fetchAgentRecord, type ApiAgent } from "./api";

// GET /agents/my-team reads Fayda ID, Specialisation and the phone from the DA's DA Hierarchy node. The backend fills
// them only when the DA's User is created, so nodes made before those fields existed have them empty. Such rows get
// them from the DA's own registry record (GET /agents/{da_id}).

/** Registry reads at once. */
const RECORD_CONCURRENCY = 4;

/** The fields a My Team row takes from the registry record when it has none. */
const REGISTRY_FIELDS = ["fayda_id", "specialisation", "phone"] as const;

/** Records read this session (or being read), by DA-ID; null when the read failed or was refused. */
const records = new Map<string, Promise<ApiAgent | null>>();

function readRecord(daId: string): Promise<ApiAgent | null> {
  const known = records.get(daId);
  if (known) return known;
  const read = fetchAgentRecord(daId).catch((err: unknown) => {
    logFailedRequest(`GET /agents/${daId}`, err);
    return null;
  });
  records.set(daId, read);
  return read;
}

/** True when the row lacks any of the registry fields. */
export const lacksRegistryFields = (agent: ApiAgent) => !!agent.da_id && REGISTRY_FIELDS.some((f) => !agent[f]);

/**
 * The rows with their empty Fayda ID, Specialisation and phone filled from each DA's registry record. Rows that have
 * them, rows without a DA-ID, and rows whose record cannot be read are returned as they are.
 */
export async function withRegistryFields(agents: ApiAgent[]): Promise<ApiAgent[]> {
  return mapWithLimit(agents, RECORD_CONCURRENCY, async (agent) => {
    if (!lacksRegistryFields(agent)) return agent;
    const record = await readRecord(agent.da_id);
    if (!record) return agent;
    const filled = { ...agent };
    for (const f of REGISTRY_FIELDS) if (!filled[f] && record[f]) filled[f] = record[f];
    return filled;
  });
}
