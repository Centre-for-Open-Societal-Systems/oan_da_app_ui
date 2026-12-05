"use client";

import { listAgents, type ApiAgent } from "@/features/agents";
import { Dropdown } from "@/components/ui/Dropdown";
import { FormField } from "@/components/ui/FormField";
import { LAZY_OPTIONS_LIMIT, useLazyOptions } from "@/components/ui/useLazyOptions";

interface DaPickerProps {
  value: ApiAgent | null;
  onChange: (agent: ApiAgent | null) => void;
}

const placeLabel = (a: ApiAgent) => a.kebele_name || a.woreda_name || a.kebele || a.woreda || "";
const optionOf = (a: ApiAgent) => ({ value: a.da_id, label: a.full_name || a.da_id, description: [a.da_id, placeLabel(a)].filter(Boolean).join(" · ") });

// Officers (Supervisor / Admin) plan a visit for one of their DAs: the visit goes to that DA's plan. The DAs are read
// from GET /agents only when the field is opened, and typing searches them by name or DA-ID on the server.
export function DaPicker({ value, onChange }: DaPickerProps) {
  const agents = useLazyOptions(
    "agents",
    async (search) => (await listAgents({ search: search || undefined, limit: LAZY_OPTIONS_LIMIT })).agents.filter((a) => a.active_status !== "Separated"),
    (err) => (err instanceof Error ? err.message : "Could not load the development agents."),
  );
  const options = agents.items.map(optionOf);
  // The picked DA keeps its label while a search shows others.
  if (value && !options.some((o) => o.value === value.da_id)) options.unshift(optionOf(value));

  return (
    <FormField label="Development agent" htmlFor="visit-da" required hint={agents.error ?? "The visit is added to this DA's plan."} hintTone={agents.error ? "error" : "muted"}>
      <Dropdown
        id="visit-da"
        searchable
        value={value?.da_id ?? ""}
        onChange={(daId) => onChange(agents.items.find((a) => a.da_id === daId) ?? (value?.da_id === daId ? value : null))}
        options={options}
        onSearch={agents.onSearch}
        placeholder="Select a development agent"
        searchPlaceholder="Search by name or DA-ID…"
        noResultsText={agents.loading ? "Loading development agents…" : (agents.error ?? "No development agent matches")}
      />
    </FormField>
  );
}
