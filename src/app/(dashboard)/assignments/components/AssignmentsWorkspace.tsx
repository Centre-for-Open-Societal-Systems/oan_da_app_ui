"use client";

import { todayIso } from "@/lib/utils";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { FARMER_PAGE_TABS, apiFarmerToFarmer, listFarmers, resolveFarmerInternalId, useFarmerFunctionalIds, useKebeleFarmerCounts } from "@/features/farmers";
import { Dropdown, withPicked } from "@/components/ui/Dropdown";
import { AdvancedFiltersButton } from "@/components/ui/AdvancedFiltersButton";
import { MENU_ICONS, RowMenu } from "@/components/ui/RowMenu";
import { PersonCell } from "@/components/ui/PersonCell";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Pill } from "@/components/ui/Pill";
import { Banner } from "@/components/ui/Banner";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { SearchInput } from "@/components/ui/SearchInput";
import { FilterDropdown, type FilterOption } from "@/components/ui/FilterDropdown";
import { AdvancedFiltersDrawer, type FilterFieldConfig, type FilterSelection } from "@/components/ui/AdvancedFiltersDrawer";
import { useAuthStore } from "@/store/useAuthStore";
import { matchesQuery, searchPlaceholder } from "@/lib/search";
import {
  AGENT_STATUS_TONE,
  ASSIGNMENT_TONE,
  assignAgent,
  assignFarmer,
  assignmentActivity,
  formatAssignmentDate,
  listAssignments,
  listFarmerAssignments,
  newClientOpId,
  toAgentAssignment,
  type AgentAssignment,
  type AssignmentSummary,
  type AssociationMode,
  type FarmerAssignmentRecord,
} from "@/features/assignments";
import { isSeparatedAgent, listMyTeam, type ApiAgent } from "@/features/agents";
import { LAZY_OPTIONS_LIMIT, LAZY_SEARCH_DEBOUNCE_MS, useLazyOptions } from "@/components/ui/useLazyOptions";
import { SegmentTabs } from "@/components/ui/SegmentTabs";
import { PAGE_SIZES, TablePagination } from "@/components/ui/TablePagination";
import { AreaPicker, areaCodesOf, areaFilterOptions, useAreaNames, useScopeAreaNames, useScopeAreas, type AreaSelection } from "@/features/geo";
import { useUserNames } from "@/features/users";
import { AssignmentActivityCard } from "./AssignmentActivityCard";


const STATUSES = ["Active", "Unassigned", "On-leave", "Separated"];
const ASSIGNMENT_STATES = ["Proposed", "Validated", "Flagged", "Effective", "Superseded"];
const NO_KEBELE = "—";

const SEARCH_PLACEHOLDER = searchPlaceholder(["Agent", "DA-ID", "Woreda", "Kebele", "Farmers", "Status"]);
const DA_SEARCH_PLACEHOLDER = searchPlaceholder(["Farmer-ID", "Farmer name", "Assigned by"]);
const FARMER_ASSIGNMENTS_PLACEHOLDER = searchPlaceholder(["Farmer name", "Farmer-ID", "Agent", "DA-ID"]);

/** The officer's two lists: agents posted to Kebeles, and farmers assigned to agents. */
type AssignmentView = "kebele" | "farmer";

const optionsOf = (values: string[], order?: readonly string[], label?: (v: string) => string): FilterOption[] =>
  (order ?? [...new Set(values)]).map((value) => ({ value, label: label ? label(value) : value, count: values.filter((v) => v === value).length }));

const has = (set: Set<string>, value: string) => set.size === 0 || set.has(value);
const countActive = (filters: FilterSelection) => Object.values(filters).filter((set) => set.size > 0).length;
const messageOf = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

const isoToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

interface AgentFilters extends FilterSelection {
  woreda: Set<string>;
  kebele: Set<string>;
  status: Set<string>;
  assignment: Set<string>;
}
const EMPTY_AGENT_FILTERS: AgentFilters = { woreda: new Set(), kebele: new Set(), status: new Set(), assignment: new Set() };


interface Draft {
  /** "kebele": post the agent to a Kebele (POST /assignments). "farmer": assign one farmer to the agent (POST /farmer-assignments). */
  kind: "kebele" | "farmer";
  daId: string;
  /** Farmer form: the picked farmer's Farmer Registry internal_record_id. */
  farmerId: string;
  /** Woreda and Kebele geo Master Data codes. */
  woreda: string;
  kebele: string;
  /** The Kebele's name as the area picker shows it. */
  kebeleName?: string;
  /** Region and Zone codes above the Kebele, from the area picker; POST /farmer-assignments needs the whole chain. */
  region?: string;
  zone?: string;
  effectiveDate: string;
  reason: string;
  mode: AssociationMode | "";
  /** The picked agent: name, portal User (POST /assignments needs it) and current Kebele. */
  agent?: { name: string; user: string | null; kebele: string | null };
  /** The picked farmer's name (farmer_name of POST /farmer-assignments). */
  farmerName?: string;
  /** Opened from the header "Assign Farmer" / "Assign Kebele" buttons — the officer picks the agent in the modal. */
  pickAgent?: boolean;
  /** One id per opened form, so a retried commit is not recorded twice. */
  opId: string;
}

type Loaded<T> = { data: T | null; error: string | null };

/** Farmers are always linked from the Kebele: the Kebele form no longer offers Manual. */
const AUTO_ASSOCIATION: AssociationMode = "Automatic";
/** Farmers offered in the Assign Farmer form: one page of GET /farmers (the My Farmers list); typing searches the whole list. */
const FARMER_PICK_PAGE_SIZE = 100;


/** Events shown in "Recent assignment activity". */
const ACTIVITY_LIMIT = 5;

// FR-05 Agent Assignment. Supervisor / Admin: the DA Kebele Assignments (GET /assignments) with their effective date,
// "Assign Kebele" (POST /assignments; a new posting supersedes the DA's earlier one) and "Assign Farmer"
// (POST /farmer-assignments). A DA: the farmers assigned to them (GET /farmer-assignments). DA and Supervisor also see
// the recent assignment activity.
export function AssignmentsWorkspace() {
  const role = useAuthStore((s) => s.role);
  const canAssign = role === "Supervisor" || role === "Admin";
  const isDA = role === "DA";
  // "Recent assignment activity" is shown to the DA only.
  const showActivity = isDA;
  const router = useRouter();
  const profileDaId = useAuthStore((s) => s.profile?.daId ?? null);
  // A DA's posting from /me (the Kebele of their hierarchy node).
  const ownKebeles = useAuthStore((s) => s.profile?.kebeles);
  const me = useAuthStore((s) => s.user);
  const nameOf = useUserNames();
  // A Supervisor with one Woreda in scope (from /me) assigns inside it only, so the form starts on it and keeps it.
  const scopeWoredas = useAuthStore((s) => s.profile?.scope?.woredas);
  const ownWoreda = role === "Supervisor" && scopeWoredas?.length === 1 ? scopeWoredas[0] : "";
  const [reload, setReload] = useState(0);
  // Supervisor, Admin, Executive: Kebele assignments or farmer assignments (display only; the DA acts on their own).
  const [view, setView] = useState<AssignmentView>("kebele");
  const [list, setList] = useState<Loaded<{ rows: AgentAssignment[]; summary: AssignmentSummary | null }> & { key: number } | null>(null);
  /** Farmer assignments: a DA's table, and the activity for DA and Supervisor. */
  const [farmerList, setFarmerList] = useState<Loaded<FarmerAssignmentRecord[]> & { key: number } | null>(null);
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<AgentFilters>(EMPTY_AGENT_FILTERS);
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<{ tone: "success" | "warning"; title: string; body: string } | null>(null);

  // Woreda and Kebele names for display, from the geo Master Data (the rows carry codes); codes show until then.
  const areaNames = useAreaNames((list?.data?.rows ?? []).flatMap((r) => [r.woredaCode, r.kebeleCode]));

  // The DA Kebele Assignments the caller may read (a DA's own feed the activity), and the farmer assignments.
  useEffect(() => {
    let current = true;
    listAssignments()
      .then(({ rows, summary }) => current && setList({ key: reload, data: { rows: rows.map((r) => toAgentAssignment(r)), summary: summary ?? null }, error: null }))
      .catch((err: unknown) => current && setList({ key: reload, data: null, error: messageOf(err, "Could not load assignments.") }));
    if (isDA) {
      // The DA's own farmers: the server filters by the agent's portal User (the signed-in user), so the list is not
      // cut by the page limit of a whole Kebele; the rows are also checked below without case.
      listFarmerAssignments(me?.id ? { agent: me.id } : {})
        .then(({ rows }) => current && setFarmerList({ key: reload, data: rows, error: null }))
        .catch((err: unknown) => current && setFarmerList({ key: reload, data: null, error: messageOf(err, "Could not load the farmer assignments.") }));
    }
    return () => {
      current = false;
    };
  }, [isDA, reload, me?.id]);

  const loading = list?.key !== reload;
  const rows = useMemo(
    () =>
      (list?.data?.rows ?? []).map((r) => ({
        ...r,
        woreda: (r.woredaCode && areaNames[r.woredaCode]) || r.woreda,
        kebele: r.kebeleCode ? areaNames[r.kebeleCode] || r.kebele : r.kebele,
      })),
    [list, areaNames],
  );
  const listError = loading ? null : (list?.error ?? null);

  // A DA's own farmer assignments: by DA-ID, or by their portal User when /me carries no DA-ID.
  const farmerLoading = farmerList?.key !== reload;
  const myFarmers = useMemo(() => {
    const all = farmerList?.data ?? [];
    if (!isDA) return all;
    const mine = new Set([profileDaId, me?.id, me?.email].filter((v): v is string => !!v).map((v) => v.toLowerCase()));
    return all.filter((f) => mine.has((f.da_id ?? "").toLowerCase()) || mine.has((f.agent ?? "").toLowerCase()));
  }, [farmerList, isDA, profileDaId, me]);
  // The DA's own DA-ID: /me has none today, so it is taken from their own farmer assignments (matched by their User).
  const ownDaId = useMemo(() => {
    if (!isDA) return null;
    return profileDaId ?? myFarmers.find((f) => f.da_id)?.da_id ?? null;
  }, [isDA, profileDaId, myFarmers]);
  // A DA sees only their own Kebele postings: by DA-ID when it is known, else those of their own Kebele (from /me);
  // with neither, none (never every agent's).
  const isOwnPosting = useCallback(
    (r: AgentAssignment) => {
      if (!isDA) return true;
      if (ownDaId) return r.daId.toUpperCase() === ownDaId.toUpperCase();
      return !!r.kebeleCode && (ownKebeles ?? []).some((k) => k.code === r.kebeleCode);
    },
    [isDA, ownDaId, ownKebeles],
  );
  const farmerError = farmerLoading ? null : (farmerList?.error ?? null);

  // Officers · Farmer assignments: GET /farmer-assignments in the caller's scope, one page at a time; the search box is
  // sent as `search` (farmer name / ID, agent name or DA-ID).
  const showFarmerList = !isDA && view === "farmer";
  const [farmerSearch, setFarmerSearch] = useState("");
  const [farmerPage, setFarmerPage] = useState(1);
  const [farmerPageSize, setFarmerPageSize] = useState(PAGE_SIZES[0]);
  useEffect(() => {
    if (!showFarmerList) return;
    const timer = setTimeout(() => setFarmerSearch(query.trim()), LAZY_SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query, showFarmerList]);
  // A new search starts on page 1.
  const [pagedSearch, setPagedSearch] = useState(farmerSearch);
  if (pagedSearch !== farmerSearch) {
    setPagedSearch(farmerSearch);
    setFarmerPage(1);
  }
  const allFarmersKey = `${farmerSearch}|${farmerPage}|${farmerPageSize}|${reload}`;
  const [allFarmers, setAllFarmers] = useState<{ key: string; rows: FarmerAssignmentRecord[]; total: number; error: string | null } | null>(null);
  useEffect(() => {
    if (!showFarmerList) return;
    let current = true;
    // The rows store the farmer's internal UUID: a typed Farmer-ID ("FR-…") is searched as that farmer's UUID.
    const searchFor = /^FR-/i.test(farmerSearch) ? resolveFarmerInternalId(farmerSearch).catch(() => farmerSearch) : Promise.resolve(farmerSearch);
    searchFor
      .then((search) => listFarmerAssignments({ search: search || undefined, limit: farmerPageSize, start: (farmerPage - 1) * farmerPageSize }))
      .then(({ rows, total }) => current && setAllFarmers({ key: allFarmersKey, rows, total, error: null }))
      .catch((err: unknown) => current && setAllFarmers({ key: allFarmersKey, rows: [], total: 0, error: messageOf(err, "Could not load the farmer assignments.") }));
    return () => {
      current = false;
    };
  }, [showFarmerList, allFarmersKey, farmerSearch, farmerPage, farmerPageSize]);
  const allFarmersLoading = allFarmers?.key !== allFarmersKey;
  const allFarmersError = allFarmersLoading ? null : (allFarmers?.error ?? null);
  const farmerAreaNames = useAreaNames((allFarmers?.rows ?? []).flatMap((f) => [f.woreda, f.kebele]));
  // Farmer assignments store the farmer's internal UUID; the tables show their Farmer-ID ("FR-…") from the registry.
  const farmerIdsShown = useFarmerFunctionalIds([...(farmerList?.data ?? []), ...(allFarmers?.rows ?? [])].map((f) => f.farmer_id));
  const farmerIdOf = (id: string) => farmerIdsShown[id] || (farmerIdsShown[id] === null ? id : "…");
  // The farmer profile opens by Farmer-ID once it is known (the profile page reads either id).
  const farmerHref = (id: string) => `/farmers/${encodeURIComponent(farmerIdsShown[id] || id)}`;

  const activity = useMemo(
    () =>
      assignmentActivity(
        rows
          .filter((r) => r.assignmentId && r.kebeleCode && isOwnPosting(r))
          .map((r) => ({ assignmentId: r.assignmentId!, daId: r.daId, agent: r.agent, kebeleCode: r.kebeleCode!, kebeleName: r.kebele ?? r.kebeleCode!, state: r.assignmentStatus, effectiveDate: r.effectiveIso ?? null })),
        myFarmers.map((f) => ({ id: f.id, daId: f.da_id, agent: f.agent_name || f.da_id, farmer: f.farmer_name || f.farmer_id, assignedAt: f.assigned_at })),
        { selfDaId: isDA ? ownDaId : null, limit: ACTIVITY_LIMIT },
      ),
    [rows, myFarmers, isDA, ownDaId, isOwnPosting],
  );

  const setFilter = (key: keyof AgentFilters) => (next: Set<string>) => setFilters((prev) => pruneKebeles({ ...prev, [key]: next }));

  // Kebele and Woreda options: the areas of the user's own area from the geo Master Data only (not the table's values).
  // With Woredas picked, the Kebeles are those Master Data lists under them; plus the "no kebele yet" bucket.
  const scopeKebeles = useScopeAreas("kebele");
  const masterWoredas = useScopeAreas("woreda");
  const woredaNameList = useScopeAreaNames("woreda");
  const kebelesFor = (woredas: Set<string>) => {
    const codes = new Set((masterWoredas ?? []).filter((w) => woredas.has(w.name)).map((w) => w.code));
    const kebeles = (scopeKebeles ?? []).filter((k) => woredas.size === 0 || codes.has(k.parent)).map((k) => k.name);
    return [...new Set([...kebeles, NO_KEBELE])];
  };
  const pruneKebeles = (next: AgentFilters): AgentFilters => {
    const allowed = new Set([...kebelesFor(next.woreda), ...rows.filter((r) => has(next.woreda, r.woreda)).map((r) => r.kebele ?? NO_KEBELE)]);
    return { ...next, kebele: new Set([...next.kebele].filter((k) => allowed.has(k))) };
  };

  const woredaOptions = areaFilterOptions(rows.map((r) => r.woreda), woredaNameList);
  const kebeleOptions = areaFilterOptions(
    rows.filter((r) => has(filters.woreda, r.woreda)).map((r) => r.kebele ?? NO_KEBELE),
    kebelesFor(filters.woreda),
    (k) => (k === NO_KEBELE ? "No kebele yet" : k),
  );
  const statusOptions = optionsOf(rows.map((r) => r.status), STATUSES);
  const assignmentOptions = optionsOf(rows.map((r) => r.assignmentStatus), ASSIGNMENT_STATES);
  const filterFields: FilterFieldConfig[] = [
    { key: "woreda", label: "Woreda", allLabel: "All woredas", placeholder: "All Woredas", options: woredaOptions },
    { key: "kebele", label: "Kebele", allLabel: "All kebeles", placeholder: "All Kebeles", options: kebeleOptions },
    { key: "status", label: "Status", allLabel: "All Status", placeholder: "All Status", options: statusOptions },
    { key: "assignment", label: "Assignment", allLabel: "All assignment states", placeholder: "All", options: assignmentOptions },
  ];

  const visible = useMemo(() => {
    return rows.filter(
      (r) =>
        has(filters.woreda, r.woreda) &&
        has(filters.kebele, r.kebele ?? NO_KEBELE) &&
        has(filters.status, r.status) &&
        has(filters.assignment, r.assignmentStatus) &&
        matchesQuery(query, r),
    );
  }, [rows, query, filters]);

  // Farmer Count: the live count of the Kebele, as My Farmers counts it (GET /farmers by kebele_code). The row's own
  // `farmers` is the backend's daily synced count, shown only until the live one arrives or when that read fails.
  const liveFarmerCounts = useKebeleFarmerCounts(useMemo(() => rows.flatMap((r) => (r.kebeleCode ? [r.kebeleCode] : [])), [rows]));
  const farmerCountOf = (r: AgentAssignment) => (r.kebeleCode ? liveFarmerCounts[r.kebeleCode] : null) ?? r.farmers;


  const openForm = (next: Omit<Draft, "opId">) => {
    setSaveError(null);
    setDraft({ ...next, opId: newClientOpId() });
  };

  // Header "Assign Farmer" / "Assign Kebele": the Woreda starts on the officer's own (or the first in the list); Kebele and agent are picked after it.
  const openNewAssign = (kind: Draft["kind"]) =>
    openForm({ kind, daId: "", farmerId: "", woreda: ownWoreda || (rows.find((r) => r.woredaCode)?.woredaCode ?? ""), kebele: "", effectiveDate: isoToday(), reason: "", mode: AUTO_ASSOCIATION, pickAgent: true });

  // The modal pickers read their options only when opened (useLazyOptions); typing searches on the server.
  const isSelf = (a: ApiAgent) => {
    const ids = [me?.id, me?.email].filter((v): v is string => !!v).map((v) => v.toLowerCase());
    return [a.user, a.email].some((v) => !!v && ids.includes(v.toLowerCase()));
  };
  const currentKebele = (daId: string) => rows.find((r) => r.daId === daId && r.assignmentStatus === "Effective")?.kebele ?? null;

  // Assign Farmer · Agent: the user's team (My Teams, GET /agents/my-team) posted to the picked Kebele, without the user.
  const farmerKebele = draft?.kind === "farmer" ? draft.kebele : "";
  const farmerAgents = useLazyOptions(
    `fa-agent:${farmerKebele}`,
    async (search) =>
      farmerKebele ? (await listMyTeam({ search: search || undefined, filters: { kebele: [farmerKebele] }, limit: LAZY_OPTIONS_LIMIT })).agents.filter((a) => !isSeparatedAgent(a) && !isSelf(a)) : [],
    (err) => messageOf(err, "Could not load your team."),
  );
  // Assign Farmer · Farmer: My Farmers (GET /farmers) of the picked Kebele, as the My Farmers Kebele filter sends it.
  const kebeleFarmers = useLazyOptions(
    `fa-farmer:${farmerKebele}`,
    async (search) =>
      farmerKebele
        ? (await listFarmers({ pageSize: FARMER_PICK_PAGE_SIZE, filterBy: { kebele_code: { eq: farmerKebele } }, ...(search ? { searchText: search } : {}) })).items.map(apiFarmerToFarmer)
        : [],
    (err) => messageOf(err, "Could not load the farmers of this Kebele."),
  );
  // Assign Kebele · Agent: the user's team (My Teams, GET /agents/my-team) in the picked Woreda or not posted yet. The
  // team comes from the DA Hierarchy, where every member has a portal User, which POST /assignments needs; a GET /agents
  // registry row has no user when no login's username matches its DA-ID exactly.
  const kebeleWoreda = draft?.kind === "kebele" ? draft.woreda : "";
  const kebeleAgents = useLazyOptions(
    `ak-agent:${kebeleWoreda}`,
    async (search) =>
      kebeleWoreda
        ? (await listMyTeam({ search: search || undefined, filters: { woreda: [kebeleWoreda, "unassigned"] }, limit: LAZY_OPTIONS_LIMIT })).agents.filter((a) => !isSeparatedAgent(a) && !isSelf(a))
        : [],
    (err) => messageOf(err, "Could not load your team."),
  );
  const pickedAgentOption = draft?.daId && draft.agent ? { value: draft.daId, label: draft.agent.name, description: draft.daId } : null;
  const pickAgent = (list: ApiAgent[], daId: string, kebeleOf: (a: ApiAgent) => string | null) =>
    setDraft((d) => {
      if (!d) return d;
      const a = list.find((x) => x.da_id === daId);
      return { ...d, daId, agent: a ? { name: a.full_name || a.da_id, user: a.user ?? null, kebele: kebeleOf(a) } : d.agent };
    });

  const draftAgent = draft && draft.daId && draft.agent ? { agent: draft.agent.name, user: draft.agent.user, kebele: draft.agent.kebele } : undefined;
  // The assign form's Woreda and Kebele from the area picker; a picked agent from another Woreda no longer fits.
  const pickDraftArea = (area: AreaSelection) =>
    setDraft((d) => {
      if (!d) return d;
      const woreda = area.woreda?.code ?? "";
      const kebele = area.kebele?.code ?? "";
      const region = area.region?.code ?? "";
      const zone = area.zone?.code ?? "";
      if (woreda === d.woreda && kebele === d.kebele && area.kebele?.name === d.kebeleName && region === d.region && zone === d.zone) return d;
      // Assign Farmer lists the agents and farmers of the Kebele, Assign Kebele the agents of the Woreda: a change
      // there clears what was picked from the old list.
      const keepAgent = d.kind === "farmer" ? kebele === d.kebele : woreda === d.woreda || !d.pickAgent;
      const keepFarmer = d.kind !== "farmer" || kebele === d.kebele;
      return {
        ...d, region, zone, woreda, kebele, kebeleName: area.kebele?.name,
        ...(keepAgent ? {} : { daId: "", agent: undefined }),
        ...(keepFarmer ? {} : { farmerId: "", farmerName: undefined }),
      };
    });

  // The form needs the whole area chain (Region → Kebele): /farmer-assignments takes all four.
  const farmerAreaMissing = !draft?.region || !draft.zone || !draft.woreda || !draft.kebele;
  const commitFarmer = async () => {
    if (!draft || !draftAgent || !draft.farmerId) return;
    if (!draft.region || !draft.zone || !draft.woreda || !draft.kebele) {
      setSaveError("Choose the Region, Zone, Woreda and Kebele first.");
      return;
    }
    const farmerName = draft.farmerName ?? draft.farmerId;
    setSaving(true);
    setSaveError(null);
    try {
      const assignment = await assignFarmer({
        region: draft.region,
        zone: draft.zone,
        woreda: draft.woreda,
        kebele: draft.kebele,
        // The agent's portal User when known (from My Teams); the DA-ID lookup needs an exact username match.
        ...(draftAgent.user ? { agent: draftAgent.user } : { da_id: draft.daId }),
        farmer_id: draft.farmerId,
        ...(draft.farmerName ? { farmer_name: draft.farmerName } : {}),
      });
      setOutcome({
        tone: "success",
        title: `${farmerName} assigned to ${draftAgent.agent}.`,
        body: `Assignment ${assignment.id} in ${draft.kebeleName || draft.kebele}.`,
      });
      setView("farmer");
      setDraft(null);
      setReload((n) => n + 1);
    } catch (err) {
      setSaveError(messageOf(err, "Could not assign the farmer. Please try again."));
    } finally {
      setSaving(false);
    }
  };

  const commit = async () => {
    if (!draft || !draft.mode || !draftAgent) return;
    if (!draftAgent.user) {
      setSaveError(`${draftAgent.agent} has no portal user yet, so a Kebele cannot be assigned. Ask the Admin to link one.`);
      return;
    }
    const kebeleName = draft.kebeleName || draft.kebele;
    const isReassign = Boolean(draftAgent.kebele);
    setSaving(true);
    setSaveError(null);
    try {
      const decision = await assignAgent({
        user: draftAgent.user,
        kebele: draft.kebele,
        ...(draft.region ? { region: draft.region } : {}),
        ...(draft.zone ? { zone: draft.zone } : {}),
        ...(draft.woreda ? { woreda: draft.woreda } : {}),
        effective_date: draft.effectiveDate,
        reason: draft.reason.trim(),
        client_op_id: draft.opId,
      });
      // Everything below is read from the backend's answer: state, geofence result, mode and effective date.
      const when = formatAssignmentDate(decision.effective_date ?? draft.effectiveDate);
      if (decision.state === "Flagged") {
        setOutcome({
          tone: "warning",
          title: `Assignment of ${draftAgent.agent} to ${kebeleName} is Flagged (out-of-bounds).`,
          body: `${decision.geofence_reason ?? "The DA's position is outside the Kebele boundary"}. It is recorded as Flagged and does not become Effective until a supervisor overrides it or the boundary data is corrected.`,
        });
      } else {
        const check = decision.geofence_result === "In-boundary" ? "geofence: in-boundary" : decision.geofence_result === "Out-of-bounds" ? "geofence: out-of-bounds" : "geofence: not checked";
        const effective = decision.state === "Effective";
        // Only an Effective assignment replaces the earlier one; Proposed / Validated still wait in the approval workflow.
        const prior = !isReassign
          ? ""
          : effective
            ? `Prior assignment (${draftAgent.kebele}) is now Superseded. `
            : `Prior assignment (${draftAgent.kebele}) stays in force until this one is approved. `;
        const stateText = decision.state ? `${decision.state}, ` : "";
        setOutcome({
          tone: "success",
          title: `${draftAgent.agent} ${isReassign ? "reassigned" : "assigned"} to ${kebeleName} — ${stateText}effective ${when} (${check}).`,
          body: `${decision.name ? `Assignment ${decision.name}. ` : ""}${!effective && decision.state ? "It is waiting for approval in the Approvals inbox. " : ""}${prior}Farmer association: ${decision.mode.toLowerCase()}. The DA gets an Assignment notification.`,
        });
      }
      setView("kebele");
      setDraft(null);
      setReload((n) => n + 1);
    } catch (err) {
      setSaveError(messageOf(err, "Could not save the assignment. Please try again."));
    } finally {
      setSaving(false);
    }
  };

  // Styled as the My Teams grid: S. No., the person with their ID underneath, plain cells, a hover row menu.
  const snoClass = "w-12 sm:w-14 px-2 sm:px-3 text-center whitespace-nowrap";
  const cellClass = "px-2.5 sm:px-3.5 whitespace-nowrap";
  const text = (value: string | null | undefined) => (value ? <span className="text-[13px] text-slate-700">{value}</span> : <span className="text-[13px] text-subtle">—</span>);
  const rowMenu = (label: string, href: string) => (
    <div className="flex items-center justify-center" onClick={(e) => e.stopPropagation()}>
      <RowMenu openOnHover label={label} items={[{ label: "View", icon: MENU_ICONS.view, href }]} />
    </div>
  );

  // Supervisor / Admin: one row per Kebele assignment. A new posting is made with "Assign Kebele", so rows carry no
  // Reassign; the effective date has its own column.
  const columns: Column<AgentAssignment>[] = [
    { key: "sno", header: "S. No.", align: "center", className: snoClass, cell: (r) => <span className="text-[13px] font-medium text-slate-500">{visible.indexOf(r) + 1}</span> },
    {
      key: "agent",
      header: "Development Agent",
      className: cellClass,
      cell: (r) => (
        <PersonCell
          name={r.agent || r.daId}
          subtitle={r.daId}
          renderName={(name) => <Link href={`/agents/${r.daId}`} className="hover:text-brand-green" onClick={(e) => e.stopPropagation()}>{name}</Link>}
        />
      ),
    },
    {
      key: "kebele",
      header: <FilterDropdown label="Assigned Kebele" allLabel="All kebeles" options={kebeleOptions} selected={filters.kebele} onApply={setFilter("kebele")} />,
      className: cellClass,
      cell: (r) =>
        r.kebele ? (
          <span className="whitespace-nowrap text-[13px] font-medium leading-tight text-ink">
            {r.kebele}
            <span className="block text-[11.5px] font-normal text-muted">{r.woreda}</span>
          </span>
        ) : (
          <span className="text-[13px] text-subtle">Unassigned</span>
        ),
    },
    { key: "effectiveDate", header: "Effective date", className: cellClass, cell: (r) => text(r.effectiveDate) },
    { key: "farmers", header: "Farmer Count", align: "center", className: "px-2 sm:px-3 text-center whitespace-nowrap", cell: (r) => <span className="text-[13px] text-slate-700">{farmerCountOf(r).toLocaleString()}</span> },
    {
      key: "status",
      header: <FilterDropdown label="Status" allLabel="All Status" options={statusOptions} selected={filters.status} onApply={setFilter("status")} />,
      className: cellClass,
      cell: (r) => <Pill tone={AGENT_STATUS_TONE[r.status]} dot>{r.status}</Pill>,
    },
    {
      key: "assignment",
      header: <FilterDropdown label="Assignment" allLabel="All assignment states" options={assignmentOptions} selected={filters.assignment} onApply={setFilter("assignment")} />,
      className: cellClass,
      cell: (r) => <Pill tone={ASSIGNMENT_TONE[r.assignmentStatus]}>{r.assignmentStatus}{r.geofence === "Out-of-bounds" ? " · out-of-bounds" : ""}</Pill>,
    },
    { key: "assignedBy", header: "Assigned by", className: cellClass, cell: (r) => text(r.assignedBy) },
    { key: "actions", header: "Action", align: "center", className: "px-2.5 sm:px-4 text-center whitespace-nowrap", cell: (r) => rowMenu(`Actions for ${r.agent || r.daId}`, `/agents/${r.daId}`) },
  ];

  // A DA: the farmers assigned to them, newest first.
  const farmerRows = useMemo(
    () =>
      myFarmers
        .map((f) => ({ ...f, assignedByName: nameOf(f.assigned_by) ?? f.assigned_by ?? "" }))
        .filter((f) => matchesQuery(query, { farmerId: f.farmer_id, functionalId: farmerIdsShown[f.farmer_id] ?? "", farmer: f.farmer_name ?? "", assignedBy: f.assignedByName }))
        .sort((a, b) => (b.assigned_at ?? "").localeCompare(a.assigned_at ?? "")),
    [myFarmers, nameOf, query, farmerIdsShown],
  );
  type FarmerRow = (typeof farmerRows)[number];
  const farmerColumns: Column<FarmerRow>[] = [
    { key: "sno", header: "S. No.", align: "center", className: snoClass, cell: (f) => <span className="text-[13px] font-medium text-slate-500">{farmerRows.indexOf(f) + 1}</span> },
    { key: "farmer", header: "Farmer", className: cellClass, cell: (f) => <PersonCell name={f.farmer_name || farmerIdOf(f.farmer_id)} subtitle={farmerIdOf(f.farmer_id)} /> },
    { key: "effectiveDate", header: "Effective date", className: cellClass, cell: (f) => text(formatAssignmentDate(f.assigned_at)) },
    { key: "assignedBy", header: "Assigned by", className: cellClass, cell: (f) => text(f.assignedByName) },
    { key: "actions", header: "Action", align: "center", className: "px-2.5 sm:px-4 text-center whitespace-nowrap", cell: (f) => rowMenu(`Actions for ${f.farmer_name || farmerIdOf(f.farmer_id)}`, farmerHref(f.farmer_id)) },
  ];

  // Officers: every farmer assignment in scope, newest first (the API's order).
  const officerFarmerRows = allFarmersLoading ? [] : (allFarmers?.rows ?? []);
  const farmerRowNo = (f: FarmerAssignmentRecord) => (farmerPage - 1) * farmerPageSize + officerFarmerRows.indexOf(f) + 1;
  const area = (code: string | null | undefined) => (code ? farmerAreaNames[code] || code : null);
  const officerFarmerColumns: Column<FarmerAssignmentRecord>[] = [
    { key: "sno", header: "S. No.", align: "center", className: snoClass, cell: (f) => <span className="text-[13px] font-medium text-slate-500">{farmerRowNo(f)}</span> },
    { key: "farmer", header: "Farmer", className: cellClass, cell: (f) => <PersonCell name={f.farmer_name || farmerIdOf(f.farmer_id)} subtitle={farmerIdOf(f.farmer_id)} /> },
    { key: "agent", header: "Agent", className: cellClass, cell: (f) => <PersonCell name={f.agent_name || f.da_id || f.agent} subtitle={f.da_id || undefined} /> },
    { key: "kebele", header: "Kebele", className: cellClass, cell: (f) => text(area(f.kebele)) },
    { key: "woreda", header: "Woreda", className: cellClass, cell: (f) => text(area(f.woreda)) },
    { key: "assignedAt", header: "Assigned on", className: cellClass, cell: (f) => text(formatAssignmentDate(f.assigned_at)) },
    { key: "assignedBy", header: "Assigned by", className: cellClass, cell: (f) => text(nameOf(f.assigned_by) ?? f.assigned_by) },
    { key: "actions", header: "Action", align: "center", className: "px-2.5 sm:px-4 text-center whitespace-nowrap", cell: (f) => rowMenu(`Actions for ${f.farmer_name || farmerIdOf(f.farmer_id)}`, farmerHref(f.farmer_id)) },
  ];

  return (
    <>
      <PageHeader
        tabs={FARMER_PAGE_TABS}
        activeHref="/assignments"
        title="Agent Assignment"
        description="Links a DA to their Kebele of operation and, through it, to the farmers they serve. Assign with an effective date; the backend records the geofence result and notifies the DA."
        actions={
          // Supervisor and Admin only: link one farmer to an agent, or post an agent to a Kebele.
          canAssign && (
            <>
              {([["Assign Farmer", "farmer"], ["Assign Kebele", "kebele"]] as const).map(([label, kind]) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => openNewAssign(kind)}
                  className="inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-md bg-brand-green px-4 text-[14px] font-semibold text-white transition-colors hover:bg-brand-green-dark"
                >
                  <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" aria-hidden="true">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                  {label}
                </button>
              ))}
            </>
          )
        }
      />

      {outcome && <Banner tone={outcome.tone} title={outcome.title} onDismiss={() => setOutcome(null)}>{outcome.body}</Banner>}
      {!isDA && listError && <Banner tone="error" title="Could not load assignments">{listError}</Banner>}
      {isDA && farmerError && <Banner tone="error" title="Could not load your farmer assignments">{farmerError}</Banner>}

      {!isDA && (
        <SegmentTabs<AssignmentView>
          label="Assignment type"
          className="rounded-xl"
          active={view}
          onChange={(k) => {
            setView(k);
            setQuery("");
          }}
          tabs={[
            { key: "kebele", label: "Kebele assignments" },
            { key: "farmer", label: "Farmer assignments" },
          ]}
        />
      )}

      <div className={showActivity ? "grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]" : "contents"}>
      <Card className="min-w-0 overflow-hidden p-0 shadow-card">
        {/* Toolbar, as on My Teams. */}
        <div className="flex flex-col gap-3 px-3.5 py-3 sm:px-5 sm:py-4 md:flex-row md:items-center md:justify-between">
          <div className="flex shrink-0 items-center gap-2.5">
            <h2 className="whitespace-nowrap text-[15px] sm:text-[17px] font-semibold text-ink">{isDA ? "Farmers assigned to me" : showFarmerList ? "Farmer assignments" : "Kebele assignments"}</h2>
            {isDA
              ? !farmerLoading && !farmerError && <span className="text-[12.5px] sm:text-[13px] text-muted">{myFarmers.length.toLocaleString()} assigned</span>
              : showFarmerList
                ? !allFarmersLoading && !allFarmersError && <span className="text-[12.5px] sm:text-[13px] text-muted">{(allFarmers?.total ?? 0).toLocaleString()} in your scope</span>
                : !loading && !listError && <span className="text-[12.5px] sm:text-[13px] text-muted">{rows.length.toLocaleString()} in your scope</span>}
          </div>
          <div className="flex items-center gap-2 sm:gap-3 w-full md:w-auto">
            <SearchInput
              value={query}
              onChange={setQuery}
              placeholder={isDA ? DA_SEARCH_PLACEHOLDER : showFarmerList ? FARMER_ASSIGNMENTS_PLACEHOLDER : SEARCH_PLACEHOLDER}
              className="flex-1 min-w-0 md:w-[260px] lg:w-[280px]"
            />
            {!isDA && !showFarmerList && (
              <AdvancedFiltersButton
                activeCount={countActive(filters)}
                onClick={() => setIsFiltersOpen(true)}
                className="shrink-0 h-10 px-3 sm:px-4"
              />
            )}
          </div>
        </div>
        {isDA ? (
          <DataTable
            itemLabel="farmers"
            columns={farmerColumns}
            rows={farmerRows}
            rowKey={(f) => f.id}
            minWidth="min-w-[760px] xl:min-w-full"
            onRowClick={(f) => router.push(farmerHref(f.farmer_id))}
            state={farmerLoading ? "loading" : farmerError ? "error" : "ready"}
            onRetry={() => setReload((n) => n + 1)}
            emptyTitle={myFarmers.length === 0 ? "No farmers assigned to you yet" : "No farmers match your search"}
            emptyHint={myFarmers.length === 0 ? undefined : "Try a different search."}
          />
        ) : showFarmerList ? (
          <>
            <DataTable
              itemLabel="farmer assignments"
              columns={officerFarmerColumns}
              rows={officerFarmerRows}
              rowKey={(f) => f.id}
              paginate={false}
              minWidth="min-w-[1060px] xl:min-w-full"
              onRowClick={(f) => router.push(farmerHref(f.farmer_id))}
              state={allFarmersLoading ? "loading" : allFarmersError ? "error" : "ready"}
              onRetry={() => setReload((n) => n + 1)}
              emptyTitle={farmerSearch ? "No farmer assignments match your search" : "No farmers assigned in your area yet"}
              emptyHint={farmerSearch ? "Try a different search." : undefined}
            />
            <TablePagination
              page={farmerPage}
              pageSize={farmerPageSize}
              total={allFarmersLoading ? 0 : (allFarmers?.total ?? 0)}
              itemLabel="farmer assignments"
              onPageChange={setFarmerPage}
              onPageSizeChange={(size) => {
                setFarmerPageSize(size);
                setFarmerPage(1);
              }}
            />
          </>
        ) : (
          <DataTable
            itemLabel="assignments"
            columns={columns}
            rows={visible}
            rowKey={(r) => r.assignmentId ?? r.daId}
            minWidth="min-w-[1060px] xl:min-w-full"
            onRowClick={(r) => router.push(`/agents/${r.daId}`)}
            state={loading ? "loading" : listError ? "error" : "ready"}
            onRetry={() => setReload((n) => n + 1)}
            emptyTitle={rows.length === 0 ? "No assignments in your area" : "No assignments match the selected filters"}
            emptyHint={rows.length === 0 ? undefined : "Clear a filter or try a different search."}
          />
        )}

        <AdvancedFiltersDrawer
          isOpen={isFiltersOpen}
          onClose={() => setIsFiltersOpen(false)}
          fields={filterFields}
          filters={filters}
          onApply={(next) =>
            setFilters(
              pruneKebeles({
                woreda: next.woreda ?? new Set(),
                kebele: next.kebele ?? new Set(),
                status: next.status ?? new Set(),
                assignment: next.assignment ?? new Set(),
              }),
            )
          }
        />
      </Card>
      {showActivity && <AssignmentActivityCard items={activity} loading={loading || farmerLoading} />}
      </div>

      {draft && draft.kind === "farmer" && (
        <Modal isOpen onClose={() => !saving && setDraft(null)} title="Assign Farmer" subtitle={draftAgent ? `${draftAgent.agent} · ${draft.daId}` : "Select an agent and a farmer"} size="lg"
          footer={<><Button variant="outline" onClick={() => setDraft(null)} disabled={saving}>Cancel</Button><Button variant="brand" disabled={saving || !draftAgent || !draft.farmerId || farmerAreaMissing} onClick={commitFarmer}>{saving ? "Assigning…" : "Assign farmer"}</Button></>}
        >
          {saveError && <Banner tone="error" title="Farmer not assigned" className="mb-4">{saveError}</Banner>}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {/* The Kebele narrows the agents to those posted there; the assignment carries the whole area chain. */}
            <AreaPicker
              depth="kebele"
              required
              idPrefix="af"
              initial={{ ...areaCodesOf(draft.woreda), ...(draft.kebele ? { kebele: draft.kebele } : {}) }}
              onChange={pickDraftArea}
              className="sm:col-span-2"
            />
            <FormField
              label="Agent"
              htmlFor="af-agent"
              required
              className="sm:col-span-2"
              hint={farmerAgents.error ?? "Your team (My Teams) posted to the selected Kebele."}
              hintTone={farmerAgents.error ? "error" : "muted"}
            >
              <Dropdown
                id="af-agent"
                searchable
                value={draft.daId}
                disabled={!draft.kebele}
                options={withPicked(
                  farmerAgents.items.map((a) => ({ value: a.da_id, label: a.full_name || a.da_id, description: [a.da_id, a.kebele_name ?? a.kebele].filter(Boolean).join(" · ") })),
                  pickedAgentOption,
                )}
                onSearch={farmerAgents.onSearch}
                onChange={(daId) => pickAgent(farmerAgents.items, daId, (a) => a.kebele_name ?? a.kebele ?? null)}
                placeholder={draft.kebele ? "Select agent" : "Select kebele first"}
                searchPlaceholder="Search by name or DA-ID…"
                noResultsText={farmerAgents.loading ? "Loading your team…" : (farmerAgents.error ?? "No agent of your team in this Kebele")}
              />
            </FormField>
            <FormField label="Farmer" htmlFor="af-farmer" required className="sm:col-span-2" hint={kebeleFarmers.error ?? "My Farmers of the selected Kebele; type a name or Farmer ID to search them."} hintTone={kebeleFarmers.error ? "error" : "muted"}>
              <Dropdown
                id="af-farmer"
                searchable
                value={draft.farmerId}
                disabled={!draft.kebele}
                options={withPicked(
                  kebeleFarmers.items.map((fm) => ({ value: fm.internalId ?? fm.id, label: fm.name, description: [fm.regId, fm.kebele].filter(Boolean).join(" · ") })),
                  draft.farmerId && draft.farmerName ? { value: draft.farmerId, label: draft.farmerName } : null,
                )}
                onSearch={kebeleFarmers.onSearch}
                onChange={(farmerId) => {
                  const fm = kebeleFarmers.items.find((x) => (x.internalId ?? x.id) === farmerId);
                  setDraft({ ...draft, farmerId, farmerName: fm?.name ?? draft.farmerName });
                }}
                placeholder={draft.kebele ? "Select farmer" : "Select kebele first"}
                searchPlaceholder="Search by name or Farmer ID…"
                noResultsText={kebeleFarmers.loading ? "Loading farmers…" : (kebeleFarmers.error ?? "No farmer in this Kebele matches")}
              />
            </FormField>
          </div>
        </Modal>
      )}

      {draft && draft.kind === "kebele" && (
        <Modal isOpen onClose={() => !saving && setDraft(null)} title={draftAgent?.kebele ? "Reassign Kebele" : "Assign Kebele"} subtitle={draftAgent ? `${draftAgent.agent} · ${draft.daId}` : "Select an agent"} size="lg"
          footer={<><Button variant="outline" onClick={() => setDraft(null)} disabled={saving}>Cancel</Button><Button variant="brand" disabled={saving || !draftAgent || !draft.woreda || !draft.kebele || !draft.mode || !draft.effectiveDate || draft.reason.trim().length < 3} onClick={commit}>{saving ? "Validating…" : <>Validate &amp; commit</>}</Button></>}
        >
          {saveError && <Banner tone="error" title="Assignment not saved" className="mb-4">{saveError}</Banner>}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <AreaPicker
              depth="kebele"
              required
              idPrefix="as"
              initial={{ ...areaCodesOf(draft.woreda), ...(draft.kebele ? { kebele: draft.kebele } : {}) }}
              onChange={pickDraftArea}
              className="sm:col-span-2"
            />
            {draft.pickAgent && (
              <FormField
                label="Agent"
                htmlFor="as-agent"
                required
                className="sm:col-span-2"
                hint={kebeleAgents.error ?? (draftAgent?.kebele ? `Currently in ${draftAgent.kebele} — committing supersedes that assignment.` : undefined)}
                hintTone={kebeleAgents.error ? "error" : "muted"}
              >
                <Dropdown
                  id="as-agent"
                  searchable
                  value={draft.daId}
                  disabled={!draft.woreda}
                  options={withPicked(
                    kebeleAgents.items.map((a) => ({ value: a.da_id, label: a.full_name || a.da_id, description: `${a.da_id} · ${currentKebele(a.da_id) ?? "unassigned"}` })),
                    pickedAgentOption,
                  )}
                  onSearch={kebeleAgents.onSearch}
                  onChange={(daId) => pickAgent(kebeleAgents.items, daId, (a) => currentKebele(a.da_id))}
                  placeholder={draft.woreda ? "Select agent" : "Select woreda first"}
                  searchPlaceholder="Search by name or DA-ID…"
                  noResultsText={kebeleAgents.loading ? "Loading agents…" : (kebeleAgents.error ?? "No agent in this Woreda matches")}
                />
              </FormField>
            )}
            <FormField label="Effective date" htmlFor="as-date" required hint="Today or later." hintTone={!!draft.effectiveDate && draft.effectiveDate < todayIso() ? "error" : "muted"}>
              <Input id="as-date" type="date" min={todayIso()} value={draft.effectiveDate} onChange={(e) => setDraft({ ...draft, effectiveDate: e.target.value })} />
            </FormField>
            {/* Not a choice: the backend always records mode "Automatic" (farmers are linked from the Kebele). */}
            <div className="flex items-start gap-2 self-end rounded-lg border border-brand-border bg-brand-mint px-3 py-2.5 text-[13px] text-ink-soft">
              <svg className="mt-0.5 h-4 w-4 shrink-0 text-brand-green" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="10" />
                <path d="M12 16v-4M12 8h.01" />
              </svg>
              <span>Farmer association will be done automatically based on the Kebele.</span>
            </div>
            <FormField label="Reason" htmlFor="as-reason" required className="sm:col-span-2" hint="At least 3 characters. Recorded with the assignment; reassignment supersedes the prior assignment (effective-dated)." hintTone={draft.reason.trim().length > 0 && draft.reason.trim().length < 3 ? "error" : "muted"}>
              <Input id="as-reason" value={draft.reason} onChange={(e) => setDraft({ ...draft, reason: e.target.value })} placeholder="Enter reason" />
            </FormField>
          </div>
          {draft.kebele && (
            <div className="mt-4 rounded-lg border border-line bg-surface p-3 text-[13px] text-ink-soft">
              On commit the backend records the assignment and its geofence result: <span className="font-semibold text-ink">In-boundary or Not checked → Effective</span> (the DA&apos;s earlier posting becomes Superseded), or <span className="font-semibold text-danger">Out-of-bounds → Flagged</span> with the reason. The result is shown after saving.
            </div>
          )}
        </Modal>
      )}
    </>
  );
}