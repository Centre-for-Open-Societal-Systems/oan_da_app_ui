"use client";

import { useEffect, useState } from "react";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { AdvancedFiltersButton } from "@/components/ui/AdvancedFiltersButton";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { TotalBadge } from "@/components/ui/TablePagination";
import { Pill, type PillTone } from "@/components/ui/Pill";
import { Banner } from "@/components/ui/Banner";
import { SearchInput } from "@/components/ui/SearchInput";
import { FilterDropdown, type FilterOption } from "@/components/ui/FilterDropdown";
import { AdvancedFiltersDrawer, type FilterFieldConfig, type FilterSelection } from "@/components/ui/AdvancedFiltersDrawer";
import { areaLabel } from "@/features/assignments";
import { useAreaNames, useScopeAreas } from "@/features/geo";
import { listRbacAssignments, toPortalRoleFromBackend, type RbacAssignmentRecord } from "@/features/users";
import { ROLE_LABELS, ROLES, type Role } from "@/lib/rbac";
import { matchesQuery, searchPlaceholder } from "@/lib/search";
import { useAuthStore } from "@/store/useAuthStore";
import { useUserNames } from "./userNames";

// §5 RBAC assignment: user_id, role, active, region_scope, woreda_scope, effective_from/to, assigned_by. Read only.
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
  effectiveFrom: string;
  effectiveTo: string;
  assignedBy: string;
}

const ROLE_TONE: Record<Role, PillTone> = { DA: "green", Supervisor: "blue", Executive: "purple", Admin: "red", CommsOfficer: "amber", SuperAdmin: "red" };

const SEARCH_PLACEHOLDER = searchPlaceholder(["User", "Role", "Scope", "Active", "Effective", "Assigned by"]);

const optionsOf = (values: string[], order?: readonly string[], label?: (v: string) => string): FilterOption[] =>
  (order ?? [...new Set(values)]).map((value) => ({ value, label: label ? label(value) : value, count: values.filter((v) => v === value).length }));

const formatIso = (iso: string | null) => (iso ? new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "—");

/** A backend assignment as a table row. The record carries the user id only; the name is looked up (useUserNames). */
function toRow(r: RbacAssignmentRecord): RbacAssignment | null {
  const role = toPortalRoleFromBackend(r.role);
  if (!role) return null;
  return {
    assignmentId: r.name,
    userId: r.user,
    role,
    daId: r.da_id ?? "",
    active: !!r.active,
    regionScope: r.region_scope ?? "",
    zoneScope: r.zone_scope ?? "",
    woredaScope: r.woreda_scope ?? "",
    effectiveFrom: formatIso(r.effective_from),
    effectiveTo: formatIso(r.effective_to),
    assignedBy: r.assigned_by,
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

// Users & Roles (Admin), read only: every role assignment from GET /rbac-assignments, each user by name.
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
    listRbacAssignments()
      .then(({ items }) => {
        if (!current) return;
        const rows = items.map(toRow).filter((r): r is RbacAssignment => !!r);
        setUsers(rows);
        setLoadNote(rows.length < items.length ? { tone: "info", text: `${items.length - rows.length} assignment(s) with a role this portal does not use were left out.` } : null);
      })
      .catch((err) => current && setLoadNote({ tone: "warning", text: err instanceof Error ? err.message : "Could not load users." }))
      .finally(() => current && setLoaded(true));
    return () => {
      current = false;
    };
  }, [hasBackendSession]);

  // The user's name (DA-ID for a DA's assignment as a second key), else the id itself.
  const userName = (u: RbacAssignment) => nameOf(u.userId) ?? nameOf(u.daId) ?? u.userId;
  const assignedByName = (u: RbacAssignment) => nameOf(u.assignedBy) ?? u.assignedBy;

  // Scopes are stored as area-master codes; the names make the table readable. Older rows that hold a name show as is.
  const areaNames = useAreaNames(users.flatMap((u) => [u.regionScope, u.woredaScope]));
  const scopeText = (code: string) => areaLabel(areaNames, code);
  const [filters, setFilters] = useState<UserFilters>(EMPTY);
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);

  const activeFilterCount = Object.values(filters).filter((set) => set.size > 0).length;
  const setFilter = (key: keyof UserFilters) => (next: Set<string>) => setFilters((prev) => ({ ...prev, [key]: next }));

  const roleOptions = optionsOf(users.map((u) => u.role), ROLES, (r) => ROLE_LABELS[r as Role]);
  const activeOptions = optionsOf(users.map(activeLabel), ["Active", "Inactive"]);
  // Scope options: the Regions (and the Woredas of the user's own area) from the geo Master Data only.
  const apiRegions = useScopeAreas("region") ?? [];
  const apiWoredas = useScopeAreas("woreda") ?? [];
  const apiAreaNames = Object.fromEntries([...apiRegions, ...apiWoredas].map((a) => [a.code, a.name]));
  const scopeOptionText = (code: string) => (apiAreaNames[code] && !areaNames[code] ? `${apiAreaNames[code]} (${code})` : scopeText(code));
  const regionOptions = optionsOf(users.map((u) => u.regionScope), apiRegions.map((a) => a.code), scopeOptionText);
  const scopeOptions = optionsOf(users.map((u) => u.woredaScope), apiWoredas.map((a) => a.code), scopeOptionText);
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
      matchesQuery(query, u, userName(u), assignedByName(u), ROLE_LABELS[u.role], activeLabel(u)),
  );

  const columns: Column<RbacAssignment>[] = [
    {
      key: "user",
      header: "User",
      cell: (u) => (
        <span>
          <span className="font-medium text-ink">{userName(u)}</span>
          {userName(u) !== u.userId && <span className="block text-[12px] text-muted">{u.userId}</span>}
        </span>
      ),
    },
    { key: "role", header: <FilterDropdown label="Role" allLabel="All roles" options={roleOptions} selected={filters.role} onApply={setFilter("role")} />, cell: (u) => <Pill tone={ROLE_TONE[u.role]}>{ROLE_LABELS[u.role]}</Pill> },
    { key: "scope", header: <FilterDropdown label="Scope" allLabel="All woreda scopes" options={scopeOptions} selected={filters.scope} onApply={setFilter("scope")} />, cell: (u) => <span className="text-[13px]">{scopeText(u.regionScope)}<span className="block text-[12px] text-muted">{scopeText(u.woredaScope)}</span></span> },
    { key: "active", header: <FilterDropdown label="Active" allLabel="All users" options={activeOptions} selected={filters.active} onApply={setFilter("active")} />, cell: (u) => <Pill tone={u.active ? "green" : "slate"} dot>{u.active ? "Active" : "Inactive"}</Pill> },
    { key: "eff", header: "Effective", cell: (u) => <span className="text-[13px] text-muted">{u.effectiveFrom} → {u.effectiveTo}</span> },
    { key: "by", header: "Assigned by", cell: (u) => <span className="text-[13px] text-muted">{assignedByName(u)}</span> },
  ];

  return (
    <>
      <PageHeader title="Users & Roles" description="Every user's role and Woreda/region scope, as assigned. Read only." />
      {loadNote && <Banner tone={loadNote.tone} onDismiss={() => setLoadNote(null)}>{loadNote.text}</Banner>}
      <Card className="overflow-hidden p-0 shadow-card">
        <div className="flex flex-col gap-3 px-4 py-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <div className="flex shrink-0 items-center gap-2 sm:gap-2.5 whitespace-nowrap">
              <h2 className="text-[15px] font-semibold text-ink">Users</h2>
              {(!hasBackendSession || loaded) && <TotalBadge total={rows.length} itemLabel="users" />}
            </div>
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
          showTotal={false}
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
          onApply={(next) =>
            setFilters({
              role: next.role ?? new Set(),
              active: next.active ?? new Set(),
              region: next.region ?? new Set(),
              scope: next.scope ?? new Set(),
            })
          }
        />
      </Card>
    </>
  );
}
