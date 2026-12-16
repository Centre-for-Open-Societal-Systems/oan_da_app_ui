"use client";

import { useEffect, useState } from "react";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { AdvancedFiltersButton } from "@/components/ui/AdvancedFiltersButton";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Pill, type PillTone } from "@/components/ui/Pill";
import { Banner } from "@/components/ui/Banner";
import { SearchInput } from "@/components/ui/SearchInput";
import { FilterDropdown, type FilterOption } from "@/components/ui/FilterDropdown";
import { AdvancedFiltersDrawer, type FilterFieldConfig, type FilterSelection } from "@/components/ui/AdvancedFiltersDrawer";
import { areaLabel } from "@/features/assignments";
import { useAreaNames } from "@/features/geo";
import { listWholeTeam, type ApiAgent } from "@/features/agents";
import { ROLE_LABELS, ROLES, type Role } from "@/lib/rbac";
import { matchesQuery, searchPlaceholder } from "@/lib/search";
import { useAuthStore } from "@/store/useAuthStore";
import { listRbacAssignments, useUserNames, type RbacAssignmentRecord } from "@/features/users";
import { logFailedRequest } from "@/lib/devLog";

// §5 RBAC assignment: user_id, role, active, region_scope, woreda_scope, effective_from/to. Read only. Who assigned the role is not shown (the API gives only an internal user id for it).
interface RbacAssignment {
  /** Backend assignment id (e.g. "DA-RBAC-00111"). */
  assignmentId: string;
  userId: string;
  role: Role;
  daId: string;
  active: boolean;
  regionScope: string;
  zoneScope?: string;
  woredaScope: string;
  /** The role assignment's dates as shown ("16 Dec 2026"); "—" when there is none. */
  effectiveFrom: string;
  effectiveTo: string;
  /** The same dates as sent (yyyy-mm-dd), for the Date Range filter; "" when there is none. */
  fromIso: string;
  toIso: string;
}

const ROLE_TONE: Record<Role, PillTone> = { DA: "green", Supervisor: "blue", Executive: "purple", Admin: "red", CommsOfficer: "amber", SuperAdmin: "red" };

const SEARCH_PLACEHOLDER = searchPlaceholder(["User", "Role", "Scope", "Active", "Effective"]);

const optionsOf = (values: string[], order?: readonly string[], label?: (v: string) => string): FilterOption[] =>
  (order ?? [...new Set(values)]).map((value) => ({ value, label: label ? label(value) : value, count: values.filter((v) => v === value).length }));

const formatIso = (iso: string | null | undefined) => (iso ? new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "—");

/**
 * A Development Agent of the DA Hierarchy (the My Teams list) as a table row. Role is DA. The DA Hierarchy has no
 * dates: Effective comes from the agent's role assignment (GET /rbac-assignments), "—" when none is found.
 */
function toRow(a: ApiAgent, assignment?: RbacAssignmentRecord): RbacAssignment {
  return {
    assignmentId: a.da_id,
    userId: a.user ?? "",
    role: "DA",
    daId: a.da_id,
    // da-agents sends no status, so every row reads Active by default.
    active: true,
    regionScope: a.region ?? "",
    zoneScope: a.zone ?? "",
    woredaScope: a.woreda ?? "",
    effectiveFrom: formatIso(assignment?.effective_from),
    effectiveTo: formatIso(assignment?.effective_to),
    fromIso: assignment?.effective_from?.slice(0, 10) ?? "",
    toIso: assignment?.effective_to?.slice(0, 10) ?? "",
  };
}

const activeLabel = (u: RbacAssignment) => (u.active ? "Active" : "Inactive");

interface UserFilters extends FilterSelection {
  role: Set<string>;
  active: Set<string>;
  region: Set<string>;
  scope: Set<string>;
}
const EMPTY: UserFilters = { role: new Set(), active: new Set(), region: new Set(), scope: new Set() };

/** Role assignments read at once for the Effective dates. */
const ASSIGNMENTS_LIMIT = 500;

/**
 * Whether a row's Effective period falls in the Date Range picked (either end may be open). A period with no end date
 * runs on; a row with no dates at all is left out once a range is picked.
 */
const inRange = (u: { fromIso: string; toIso: string }, range: { from: string; to: string }) => {
  if (!range.from && !range.to) return true;
  if (!u.fromIso) return false;
  return (!range.to || u.fromIso <= range.to) && (!range.from || !u.toIso || u.toIso >= range.from);
};

// Users & Roles (Admin), read only: the Development Agents of the DA Hierarchy, the same list as My Teams, each with the
// Effective dates of their role assignment. The Date Range of the Advanced Filters keeps the rows effective in it.
export function UsersRoles() {
  const [users, setUsers] = useState<RbacAssignment[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState("");
  const hasBackendSession = useAuthStore((s) => !!s.tokens);
  const [loadNote, setLoadNote] = useState<{ tone: "warning" | "info"; text: string } | null>(null);
  const nameOf = useUserNames();

  useEffect(() => {
    if (!hasBackendSession) return;
    let current = true;
    // The role assignments give each agent's Effective dates. Without them (the read failed) the list is shown all the
    // same, with "—".
    const assignments = listRbacAssignments({ limit: ASSIGNMENTS_LIMIT }).then(
      ({ items }) => items,
      (err: unknown) => {
        logFailedRequest("GET /rbac-assignments", err);
        return [] as RbacAssignmentRecord[];
      },
    );
    Promise.all([listWholeTeam(), assignments])
      .then(([agents, items]) => {
        if (!current) return;
        // An agent's assignment: by the portal User, else by DA-ID; an active one first.
        const sorted = [...items].sort((x, y) => Number(y.active) - Number(x.active));
        const find = (a: ApiAgent) => sorted.find((r) => (!!a.user && r.user === a.user) || (!!r.da_id && r.da_id === a.da_id));
        setUsers(agents.map((a) => toRow(a, find(a))));
        setLoadNote(null);
      })
      .catch((err) => current && setLoadNote({ tone: "warning", text: err instanceof Error ? err.message : "Could not load users." }))
      .finally(() => current && setLoaded(true));
    return () => {
      current = false;
    };
  }, [hasBackendSession]);

  // The user's name (DA-ID for a DA's assignment as a second key), else the DA-ID. The internal user id is never shown.
  const userName = (u: RbacAssignment) => nameOf(u.userId) ?? nameOf(u.daId) ?? (u.daId || "—");

  // Scopes are stored as area-master codes; the names make the table readable. Older rows that hold a name show as is.
  const areaNames = useAreaNames(users.flatMap((u) => [u.regionScope, u.woredaScope]));
  const scopeText = (code: string) => areaLabel(areaNames, code);
  const [filters, setFilters] = useState<UserFilters>(EMPTY);
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);
  // The Date Range of the Advanced Filters: kept on the Effective period.
  const [range, setRange] = useState({ from: "", to: "" });

  const activeFilterCount = Object.values(filters).filter((set) => set.size > 0).length + (range.from || range.to ? 1 : 0);
  const setFilter = (key: keyof UserFilters) => (next: Set<string>) => setFilters((prev) => ({ ...prev, [key]: next }));

  const roleOptions = optionsOf(users.map((u) => u.role), ROLES, (r) => ROLE_LABELS[r as Role]);
  const activeOptions = optionsOf(users.map(activeLabel), ["Active", "Inactive"]);
  // Scope options: the Regions and Woredas the users hold, from the table's own rows.
  const regionOptions = optionsOf(users.map((u) => u.regionScope), undefined, scopeText);
  const scopeOptions = optionsOf(users.map((u) => u.woredaScope), undefined, scopeText);
  const filterFields: FilterFieldConfig[] = [
    { key: "role", label: "Role", allLabel: "All roles", placeholder: "All Roles", options: roleOptions },
    { key: "active", label: "Active", allLabel: "All users", placeholder: "All", options: activeOptions },
    { key: "region", label: "Region scope", allLabel: "All regions", placeholder: "All Regions", options: regionOptions },
    { key: "scope", label: "Woreda scope", allLabel: "All woreda scopes", placeholder: "All Woreda Scopes", options: scopeOptions },
  ];

  const rows = users.filter(
    (u) =>
      (filters.role.size === 0 || filters.role.has(u.role)) &&
      (filters.active.size === 0 || filters.active.has(activeLabel(u))) &&
      (filters.region.size === 0 || filters.region.has(u.regionScope)) &&
      (filters.scope.size === 0 || filters.scope.has(u.woredaScope)) &&
      inRange(u, range) &&
      matchesQuery(query, userName(u), u.daId, scopeText(u.regionScope), scopeText(u.woredaScope), u.effectiveFrom, u.effectiveTo, ROLE_LABELS[u.role], activeLabel(u)),
  );

  const columns: Column<RbacAssignment>[] = [
    {
      key: "user",
      header: "User",
      cell: (u) => (
        <span>
          <span className="font-medium text-ink">{userName(u)}</span>
          {u.daId && userName(u) !== u.daId && <span className="block font-mono text-[12px] text-muted">{u.daId}</span>}
        </span>
      ),
    },
    { key: "role", header: <FilterDropdown label="Role" allLabel="All roles" options={roleOptions} selected={filters.role} onApply={setFilter("role")} />, cell: (u) => <Pill tone={ROLE_TONE[u.role]}>{ROLE_LABELS[u.role]}</Pill> },
    { key: "scope", header: <FilterDropdown label="Scope" allLabel="All woreda scopes" options={scopeOptions} selected={filters.scope} onApply={setFilter("scope")} />, cell: (u) => <span className="text-[13px]">{scopeText(u.regionScope)}<span className="block text-[12px] text-muted">{scopeText(u.woredaScope)}</span></span> },
    { key: "active", header: <FilterDropdown label="Active" allLabel="All users" options={activeOptions} selected={filters.active} onApply={setFilter("active")} />, cell: (u) => <Pill tone={u.active ? "green" : "slate"} dot>{u.active ? "Active" : "Inactive"}</Pill> },
    { key: "eff", header: "Effective", cell: (u) => <span className="text-[13px] text-muted">{u.effectiveFrom === "—" ? "—" : u.effectiveTo === "—" ? `From ${u.effectiveFrom}` : `${u.effectiveFrom} → ${u.effectiveTo}`}</span> },
  ];

  return (
    <>
      <PageHeader title="Users & Roles" description="Development Agents of the DA Hierarchy with their role and scope, as on My Teams. Read only." />
      {loadNote && <Banner tone={loadNote.tone} onDismiss={() => setLoadNote(null)}>{loadNote.text}</Banner>}
      <Card className="overflow-hidden p-0 shadow-card">
        <div className="flex flex-col gap-3 px-4 py-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold text-ink">Users</h2>
            <p className="mt-0.5 text-[12.5px] text-ink-soft" title="A user acts only within role, active status, Woreda/region scope and function. Visibility does not grant edit rights.">
              Deny-by-default — access only within role and scope.
            </p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center lg:shrink-0">
            <SearchInput value={query} onChange={setQuery} placeholder={SEARCH_PLACEHOLDER} />
            <AdvancedFiltersButton activeCount={activeFilterCount} onClick={() => setIsFiltersOpen(true)} />
          </div>
        </div>
        <DataTable
          itemLabel="users"
          columns={columns}
          rows={rows}
          rowKey={(u) => u.assignmentId}
          minWidth="900px"
          state={hasBackendSession && !loaded ? "loading" : "ready"}
          emptyTitle={users.length === 0 ? "No users yet" : "No users match the selected filters"}
          emptyHint={users.length === 0 ? "Role assignments appear here once they are made." : "Clear a filter or try a different search."}
        />
        <AdvancedFiltersDrawer
          isOpen={isFiltersOpen}
          onClose={() => setIsFiltersOpen(false)}
          fields={filterFields}
          filters={filters}
          onApply={(next, nextRange) => {
            setFilters({
              role: next.role ?? new Set(),
              active: next.active ?? new Set(),
              region: next.region ?? new Set(),
              scope: next.scope ?? new Set(),
            });
            setRange(nextRange);
          }}
        />
      </Card>
    </>
  );
}
