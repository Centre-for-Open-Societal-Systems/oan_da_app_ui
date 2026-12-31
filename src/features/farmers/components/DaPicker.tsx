"use client";

import { isSeparatedAgent, listDaAgents, type ApiAgent } from "@/features/agents";
import { Dropdown, withPicked } from "@/components/ui/Dropdown";
import { FormField } from "@/components/ui/FormField";
import { LAZY_OPTIONS_LIMIT, useLazyOptions } from "@/components/ui/useLazyOptions";
import { planAreaFilters, type PlanArea } from "./planVisit";

interface DaPickerProps {
  value: ApiAgent | null;
  onChange: (agent: ApiAgent | null) => void;
  /** The area the DA list is filtered to (Region, Zone, Woreda, Kebele); empty levels do not filter. */
  area?: PlanArea;
}

const placeLabel = (a: ApiAgent) => a.kebele_name || a.woreda_name || a.kebele || a.woreda || "";
const optionOf = (a: ApiAgent) => ({ value: a.da_id, label: a.full_name || a.da_id, description: [a.da_id, placeLabel(a)].filter(Boolean).join(" · ") });

// Officers (Supervisor / Admin) plan a visit for one of their DAs: the visit goes to that DA's plan. The DAs are read from
// POST /da-services/da-agents only when the field is opened, filtered to the chosen area, and typing searches them by
// name or DA-ID on the server. A new area reads the list again.
export function DaPicker({ value, onChange, area = { region: "", zone: "", woreda: "", kebele: "" } }: DaPickerProps) {
  const filters = planAreaFilters(area);
  const agents = useLazyOptions(
    `agents:${JSON.stringify(filters)}`,
    async (search) => (await listDaAgents({ search: search || undefined, filters, limit: LAZY_OPTIONS_LIMIT, includeAttendance: false })).agents.filter((a) => !isSeparatedAgent(a)),
    (err) => (err instanceof Error ? err.message : "Could not load the development agents."),
  );
  // The picked DA keeps its label while a search shows others.
  const options = withPicked(agents.items.map(optionOf), value && optionOf(value));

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
