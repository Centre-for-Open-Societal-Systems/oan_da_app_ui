"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { AdvancedFiltersButton } from "@/components/ui/AdvancedFiltersButton";
import { MENU_ICONS, RowMenu } from "@/components/ui/RowMenu";
import { PersonCell } from "@/components/ui/PersonCell";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { PAGE_SIZES, TablePagination } from "@/components/ui/TablePagination";
import { LAZY_SEARCH_DEBOUNCE_MS } from "@/components/ui/useLazyOptions";
import { Pill, type PillTone } from "@/components/ui/Pill";
import { Banner } from "@/components/ui/Banner";
import { EmptyState } from "@/components/ui/EmptyState";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/Spinner";
import { FormField } from "@/components/ui/FormField";
import { Select } from "@/components/ui/Select";
import { Checkbox } from "@/components/ui/Checkbox";
import { SearchInput } from "@/components/ui/SearchInput";
import { FilterDropdown, type FilterOption } from "@/components/ui/FilterDropdown";
import { AdvancedFiltersDrawer, type FilterFieldConfig, type FilterSelection } from "@/components/ui/AdvancedFiltersDrawer";
import { ALL_FARMER_STATUSES, apiFarmerToFarmer, describeFarmerError, FarmerAvatar, listFarmers, useFarmerIdsMatching, useFarmerNames, type Farmer } from "@/features/farmers";
import {
  addFarmersToSegment,
  CriteriaDialog,
  criteriaOf,
  describeAddResult,
  EligibilityChecklist,
  listBeneficiarySegments,
  listFarmerBeneficiaries,
  NO_CRITERIA_TEXT,
  hasEligibility,
  segmentLook,
  segmentTitle,
  type ApiFarmerBeneficiary,
  type ApiSegment,
  type SegmentIcon,
} from "@/features/beneficiaries";
import { matchesQuery, searchPlaceholder } from "@/lib/search";
import { cn } from "@/lib/utils";
import { fetchMyTeamTree, type TeamTreeNode } from "@/features/agents";
import { useAuthStore } from "@/store/useAuthStore";
import { AreaPicker, EMPTY_AREA, areaFilterOptions, useAreaNames, useOwnArea, type AreaSelection } from "@/features/geo";

// Card colours per segment tone: tinted panel, left accent, icon tile and member count.
const SEGMENT_STYLE: Partial<Record<PillTone, { card: string; tile: string; count: string }>> = {
  green: { card: "border-l-segment-green bg-segment-green-wash", tile: "bg-green-100 text-brand-green", count: "text-brand-green" },
  blue: { card: "border-l-segment-blue bg-segment-blue-wash", tile: "bg-blue-100 text-blue-600", count: "text-blue-600" },
  amber: { card: "border-l-segment-orange bg-segment-orange-wash", tile: "bg-orange-100 text-orange-600", count: "text-orange-600" },
  purple: { card: "border-l-segment-purple bg-segment-purple-wash", tile: "bg-violet-100 text-violet-700", count: "text-violet-700" },
};

const SEGMENT_ICONS: Record<SegmentIcon, ReactNode> = {
  leaf: <path d="M11 20A7 7 0 019.8 6.1C15.5 5 17 4.5 19 2c1 2 2 4.2 2 8 0 5.5-4.8 10-10 10zM2 21c0-3 1.9-5.4 5.2-6" />,
  cash: <><rect x="2" y="6" width="20" height="12" rx="2" /><circle cx="12" cy="12" r="2.5" /><path d="M6 12h.01M18 12h.01" /></>,
  drop: <path d="M12 22a7 7 0 007-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5S5 13 5 15a7 7 0 007 7z" />,
  people: <><path d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 00-3-3.9M16 3.1a4 4 0 010 7.8" /></>,
};

const SEARCH_PLACEHOLDER = searchPlaceholder(["Farmer", "Kebele", "Woreda", "Package", "Assigned by"]);

const optionsOf = (values: string[], order?: readonly string[], label?: (v: string) => string): FilterOption[] =>
  (order ?? [...new Set(values)]).map((value) => ({ value, label: label ? label(value) : value, count: values.filter((v) => v === value).length }));

const formatDate = (iso: string) => {
  const d = new Date(iso.replace(" ", "T"));
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
};

/** A Farmer Beneficiary row joined with the farmer's name (Farmer Registry lookup) and its area names (geo Master Data). */
interface Row {
  id: string;
  farmerId: string;
  name: string;
  avatar?: string;
  kebele: string;
  /** The Kebele's geo Master Data code, as the Farmer Beneficiary row stores it; the Kebele filter matches on it. */
  kebeleCode: string;
  /** The Woreda's geo code, whose Kebeles the Kebele filter lists for a user without an area of their own. */
  woredaCode: string;
  woreda: string;
  segment: string;
  linkedAt: string;
  /** Name of the user who assigned the farmer to the package (the link's `user`); "—" when it cannot be named. */
  assignedBy: string;
  /** The link's `user` as sent (login id), shown on hover. */
  assignedById: string;
  /** The package's criteria as confirmed when the farmer was added. */
  confirmedCriteria: string[];
}

interface BeneficiaryFilters extends FilterSelection {
  farmer: Set<string>;
  /** Kebele geo Master Data codes. */
  kebele: Set<string>;
  segment: Set<string>;
}
const EMPTY: BeneficiaryFilters = { farmer: new Set(), kebele: new Set(), segment: new Set() };


/** Farmers per page in the Add form's picker (GET /farmers page_size). */
const PICKER_PAGE_SIZE = 50;

type Loaded<T> = { data: T; error: null } | { data: null; error: string };
const errorText = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

/** A login id people can read (a real email) as it is; a generated one ("…@iam.internal") reads "—". */
const readableUser = (user: string) => (!user || /.internal$/i.test(user) ? "—" : user);

/** Login id (lower case) → name for everyone in the team tree (GET /agents/my-team/tree). */
/** Package cards shown at once; more packages than this get Previous / Next arrows. */
const SEGMENT_PAGE = 3;

function collectNames(node: TeamTreeNode | null, into: Map<string, string>) {
  if (!node) return;
  if (node.user && node.full_name) into.set(node.user.toLowerCase(), node.full_name);
  for (const r of node.reports ?? []) collectNames(r, into);
}

/**
 * Names for the "Assigned by" column. The farmer-beneficiaries rows carry only the login id of the user who assigned the
 * farmer, so it is named from the signed-in user and their team tree; a name not found there shows "—".
 */
function useUserNames(): Map<string, string> {
  const me = useAuthStore((s) => s.user);
  const [team, setTeam] = useState<Map<string, string>>(() => new Map());
  useEffect(() => {
    let live = true;
    fetchMyTeamTree()
      .then(({ tree }) => {
        if (!live) return;
        const names = new Map<string, string>();
        collectNames(tree, names);
        setTeam(names);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return useMemo(() => {
    const names = new Map(team);
    if (me?.name) for (const id of [me.id, me.email]) if (id) names.set(id.toLowerCase(), me.name);
    return names;
  }, [team, me]);
}

export function BeneficiariesWorkspace() {
  const router = useRouter();
  const [filters, setFilters] = useState<BeneficiaryFilters>(EMPTY);
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  // Picked farmers by id, with their record: a pick stays when the search changes and the farmer leaves the list.
  const [addFarmers, setAddFarmers] = useState<Map<string, Farmer>>(() => new Map());
  const [farmerQuery, setFarmerQuery] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [addSegment, setAddSegment] = useState("");
  // Add form, step 1: the area. Its Kebele lists the farmers to pick from and is sent with them. The levels the
  // account fixes (/me) are locked: a DA's whole area, a Supervisor's down to the Woreda, an Executive's to the Zone.
  const [addArea, setAddArea] = useState<AreaSelection>(EMPTY_AREA);
  // Bumped on each open, so the area picker starts afresh.
  const [addKey, setAddKey] = useState(0);
  const [adding, setAdding] = useState(false);
  // Add form, last step: the eligibility checklist of the picked farmers, over the form.
  const [checking, setChecking] = useState(false);
  // The package whose criteria, and the Model Farmer whose eligibility record, is open to read.
  const [criteriaFor, setCriteriaFor] = useState<ApiSegment | null>(null);
  const [recordFor, setRecordFor] = useState<Row | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "warning" | "error"; text: string } | null>(null);
  const [reload, setReload] = useState(0);
  const userNames = useUserNames();
  // Packages are created and switched on or off by an administrator, on their own page.
  const role = useAuthStore((s) => s.role);
  const isAdmin = role === "Admin";
  /** The Executive only reads Model Farmers: no Add Model Farmer. */
  const readOnly = role === "Executive";
  // A Kebele the user's own /me area fixes is no filter: the list is read for that Kebele.
  const own = useOwnArea();

  const [segments, setSegments] = useState<Loaded<ApiSegment[]> | null>(null);
  const [links, setLinks] = useState<(Loaded<ApiFarmerBeneficiary[]> & { key: string; total: number }) | null>(null);
  // Server paging of GET /farmer-beneficiaries (limit / start).
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZES[0]);
  // Farmer IDs seen on the pages loaded so far: the options of the Farmer filter.
  const [seenFarmerIds, setSeenFarmerIds] = useState<ReadonlySet<string>>(() => new Set());
  // Farmer-ID → name, from the rows of the pages loaded so far.
  const [farmerNames, setFarmerNames] = useState<Record<string, string>>({});

  useEffect(() => {
    let current = true;
    listBeneficiarySegments()
      .then((data) => current && setSegments({ data, error: null }))
      .catch((err: unknown) => current && setSegments({ data: null, error: errorText(err, "Could not load the packages.") }));
    return () => {
      current = false;
    };
  }, [reload]);

  // One page of Model Farmers from the API. A filter with exactly one value goes to the API (farmer_id,
  // beneficiary_segment, kebele are exact-match there); more than one value, and the search, narrow the page on screen.
  const one = (set: Set<string>) => (set.size === 1 ? [...set][0] : undefined);
  const farmerId = one(filters.farmer);
  const segmentId = one(filters.segment);
  const kebeleCode = one(filters.kebele);
  const linksKey = JSON.stringify([farmerId, segmentId, kebeleCode, page, pageSize, reload]);
  useEffect(() => {
    let current = true;
    listFarmerBeneficiaries({ farmer_id: farmerId, beneficiary_segment: segmentId, kebele: kebeleCode, limit: pageSize, start: (page - 1) * pageSize })
      .then(({ items, total }) => {
        if (!current) return;
        setLinks({ key: linksKey, data: items, total, error: null });
        setSeenFarmerIds((prev) => (items.every((b) => prev.has(b.farmer_id)) ? prev : new Set([...prev, ...items.map((b) => b.farmer_id)])));
        // The names the rows carry, kept across pages for the Farmer filter's options.
        const named = items.filter((b) => b.farmer_name?.trim());
        setFarmerNames((prev) => (named.every((b) => prev[b.farmer_id] === b.farmer_name!.trim()) ? prev : { ...prev, ...Object.fromEntries(named.map((b) => [b.farmer_id, b.farmer_name!.trim()])) }));
      })
      .catch((err: unknown) => current && setLinks({ key: linksKey, data: null, total: 0, error: errorText(err, "Could not load the Model Farmers.") }));
    return () => {
      current = false;
    };
  }, [linksKey, farmerId, segmentId, kebeleCode, page, pageSize]);
  const linksLoading = links?.key !== linksKey;

  // Farmers of the Kebele picked in the Add form, as on My Farmers: GET /farmers filtered by kebele_code, the search box
  // sent as search_text, one page at a time ("Load more" asks for the next one). An Administrator with no Kebele chosen
  // searches the whole registry by Farmer-ID or name instead; each farmer's area is then read from their record.
  const addKebele = addArea.kebele?.code ?? "";
  const [pickerSearch, setPickerSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setPickerSearch(farmerQuery.trim()), LAZY_SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [farmerQuery]);
  const [pickerPage, setPickerPage] = useState(1);
  // Bumped by "Try again" after a failed page.
  const [pickerRetry, setPickerRetry] = useState(0);
  const pickerKey = `${addKebele}|${pickerSearch}`;
  // The picker lists farmers: of the chosen Kebele, or (Administrator, no Kebele) of the registry once something is typed.
  const pickerActive = !!addKebele || (isAdmin && !!pickerSearch);
  const [kebeleFarmers, setKebeleFarmers] = useState<{ key: string; page: number; items: Farmer[]; total: number; totalPages: number; error: string | null } | null>(null);
  useEffect(() => {
    if (!addOpen || !pickerActive) return;
    let current = true;
    listFarmers({ searchText: pickerSearch, page: pickerPage, pageSize: PICKER_PAGE_SIZE, filterBy: addKebele ? { kebele_code: { eq: addKebele } } : undefined })
      .then(({ items, total, totalPages }) => {
        if (!current) return;
        const farmers = items.map(apiFarmerToFarmer);
        setKebeleFarmers((prev) => {
          const earlier = pickerPage > 1 && prev?.key === pickerKey ? prev.items : [];
          const ids = new Set(earlier.map((f) => f.id));
          return { key: pickerKey, page: pickerPage, items: [...earlier, ...farmers.filter((f) => !ids.has(f.id))], total, totalPages, error: null };
        });
      })
      .catch((err: unknown) => current && setKebeleFarmers((prev) => ({ key: pickerKey, page: pickerPage, items: pickerPage > 1 && prev?.key === pickerKey ? prev.items : [], total: prev?.total ?? 0, totalPages: prev?.totalPages ?? 0, error: describeFarmerError(err) })));
    return () => {
      current = false;
    };
  }, [addOpen, addKebele, pickerActive, pickerSearch, pickerPage, pickerKey, pickerRetry]);
  // A new Kebele or search starts again from page 1.
  const [pickerPageKey, setPickerPageKey] = useState(pickerKey);
  if (pickerPageKey !== pickerKey) {
    setPickerPageKey(pickerKey);
    setPickerPage(1);
  }
  const pickerList = kebeleFarmers && kebeleFarmers.key === pickerKey ? kebeleFarmers : null;
  const pickerFarmers = pickerActive ? pickerList?.items ?? null : null;
  const pickerLoading = pickerActive && (!pickerList || pickerList.page !== pickerPage || farmerQuery.trim() !== pickerSearch);
  const pickerHasMore = !!pickerList && pickerList.page < pickerList.totalPages;

  // A new area empties the farmers picked under the previous one.
  const pickAddArea = (area: AreaSelection) => {
    setAddArea(area);
    if ((area.kebele?.code ?? "") !== addKebele) {
      setAddFarmers(new Map());
      setPickerOpen(false);
    }
  };

  const pickerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!pickerOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!pickerRef.current?.contains(e.target as Node)) setPickerOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [pickerOpen]);

  const segmentList = useMemo(() => segments?.data ?? [], [segments]);
  // Package cards show three at a time; more than three get Previous / Next arrows (DA-package paging).
  const [cardStart, setCardStart] = useState(0);
  const cardStep = SEGMENT_PAGE;
  const cardMax = Math.max(0, segmentList.length - SEGMENT_PAGE);
  const cardFrom = Math.min(cardStart, cardMax);
  const pagedCards = segmentList.length > SEGMENT_PAGE;
  const titleOf = (id: string) => segmentTitle(segmentList, id);

  // Farmer names: each row carries its farmer's name (farmer_name, backend PR #206). Only a row saved before that field
  // existed has none: its farmer is looked up by Farmer-ID in the Farmer Registry.
  const unnamedIds = useMemo(() => [...new Set((links?.data ?? []).filter((b) => b.farmer_id && !b.farmer_name?.trim()).map((b) => b.farmer_id))], [links]);
  const lookedUpNames = useFarmerNames(unnamedIds);
  const areaNames = useAreaNames((links?.data ?? []).flatMap((b) => [b.kebele, b.woreda]));
  const nameOf = (id: string) => farmerNames[id] || lookedUpNames[id] || id;

  const rows = useMemo<Row[]>(() => {
    return (links?.data ?? []).map((b) => {
      return {
        id: b.name,
        farmerId: b.farmer_id,
        name: b.farmer_name?.trim() || lookedUpNames[b.farmer_id] || b.farmer_id,
        kebele: areaNames[b.kebele] ?? b.kebele,
        kebeleCode: b.kebele,
        woredaCode: b.woreda,
        woreda: areaNames[b.woreda] ?? b.woreda,
        segment: b.beneficiary_segment,
        linkedAt: formatDate(b.creation),
        assignedBy: userNames.get(b.user.toLowerCase()) ?? readableUser(b.user),
        assignedById: b.user,
        confirmedCriteria: criteriaOf(b.confirmed_criteria),
      };
    });
  }, [links, lookedUpNames, areaNames, userNames]);

  const activeFilterCount = Object.values(filters).filter((set) => set.size > 0).length;
  const applyFilters = (next: BeneficiaryFilters | ((prev: BeneficiaryFilters) => BeneficiaryFilters)) => {
    setFilters(next);
    setPage(1);
  };
  const setFilter = (key: keyof BeneficiaryFilters) => (next: Set<string>) => applyFilters((prev) => ({ ...prev, [key]: next }));
  // A segment card toggles that segment as the only selected one in the Segment filter.
  const toggleSegment = (id: string) =>
    applyFilters((prev) => ({ ...prev, segment: prev.segment.size === 1 && prev.segment.has(id) ? new Set() : new Set([id]) }));
  const singleSegment = filters.segment.size === 1 ? [...filters.segment][0] : null;

  // Filter options for the table's columns, from the table's own rows: the farmers (by Farmer ID, named from the Farmer
  // Registry) and the Kebeles (labelled with their names).
  const farmerOptions = optionsOf(rows.map((b) => b.farmerId), [...seenFarmerIds].sort((a, b) => nameOf(a).localeCompare(nameOf(b))), nameOf);
  const kebeleOptions = areaFilterOptions(rows.map((b) => b.kebeleCode), (code) => areaNames[code] ?? code);
  const segmentOptions = optionsOf(rows.map((b) => b.segment), segmentList.map((s) => s.name), titleOf);

  // The Farmer filter also searches the Farmer Registry (search_text), so a farmer with no package yet is found by Farmer-ID
  // or name. Typed text is debounced; the registry matches are listed first, then the farmers already on the page.
  const [filterSearch, setFilterSearch] = useState("");
  const [filterSearchText, setFilterSearchText] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setFilterSearchText(filterSearch.trim()), LAZY_SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [filterSearch]);
  const [registryMatches, setRegistryMatches] = useState<{ key: string; farmers: Farmer[] }>({ key: "", farmers: [] });
  useEffect(() => {
    if (!filterSearchText) return;
    let current = true;
    listFarmers({ searchText: filterSearchText, pageSize: PICKER_PAGE_SIZE, recordStatus: ALL_FARMER_STATUSES })
      .then(({ items }) => current && setRegistryMatches({ key: filterSearchText, farmers: items.map(apiFarmerToFarmer) }))
      .catch(() => current && setRegistryMatches({ key: filterSearchText, farmers: [] }));
    return () => {
      current = false;
    };
  }, [filterSearchText]);
  const registryFarmers = filterSearchText && registryMatches.key === filterSearchText ? registryMatches.farmers : [];
  const registryOptions: FilterOption[] = registryFarmers.map((f) => ({ value: f.id, label: `${f.name} · ${f.id}` }));
  const registryIds = new Set(registryOptions.map((o) => o.value));
  const farmerFieldOptions: FilterOption[] = [...registryOptions, ...farmerOptions.filter((o) => !registryIds.has(o.value))];

  const filterFields: FilterFieldConfig[] = [
    { key: "farmer", label: "Farmer", allLabel: "All farmers", placeholder: "All Farmers", options: farmerFieldOptions, onSearch: setFilterSearch },
    { key: "segment", label: "Package", allLabel: "All packages", placeholder: "All Packages", options: segmentOptions },
  ];

  // The search also finds farmers by name in the Farmer Registry (search_text), like the My Farmers search.
  const farmerMatches = useFarmerIdsMatching(query);
  const visible = rows.filter((b) => {
    const has = (set: Set<string>, value: string) => set.size === 0 || set.has(value);
    const searched = matchesQuery(query, b.name, b.farmerId, b.kebele, b.woreda, b.assignedBy, titleOf(b.segment)) || !!farmerMatches?.has(b.farmerId.toLowerCase());
    return has(filters.farmer, b.farmerId) && has(filters.kebele, b.kebeleCode) && has(filters.segment, b.segment) && searched;
  });

  const pickerMatches = pickerFarmers ?? [];
  const allMatchesPicked = pickerMatches.length > 0 && pickerMatches.every((f) => addFarmers.has(f.id));

  const togglePick = (farmer: Farmer) =>
    setAddFarmers((prev) => {
      const next = new Map(prev);
      if (next.has(farmer.id)) next.delete(farmer.id);
      else next.set(farmer.id, farmer);
      return next;
    });

  const togglePickAll = () =>
    setAddFarmers((prev) => {
      const next = new Map(prev);
      for (const f of pickerMatches) {
        if (allMatchesPicked) next.delete(f.id);
        else next.set(f.id, f);
      }
      return next;
    });

  const selectedFarmersList = useMemo(() => [...addFarmers.values()], [addFarmers]);

  const activePackageObj = useMemo(() => {
    return segmentList.find((s) => s.name === addSegment) ?? null;
  }, [segmentList, addSegment]);

  const activePkgLook = useMemo(() => {
    const idx = segmentList.findIndex((s) => s.name === addSegment);
    return idx >= 0 ? segmentLook(idx) : null;
  }, [segmentList, addSegment]);
  const activePkgStyle = activePkgLook ? SEGMENT_STYLE[activePkgLook.tone] : null;

  const openAdd = () => {
    setAddFarmers(new Map());
    setFarmerQuery("");
    setPickerSearch("");
    setPickerOpen(false);
    setAddSegment((prev) => prev || singleSegment || segmentList[0]?.name || "");
    setAddArea(EMPTY_AREA);
    setAddKey((k) => k + 1);
    setAddOpen(true);
  };

  const add = async (farmers: Farmer[]) => {
    const { region, zone, woreda, kebele } = addArea;
    // The area is the one chosen; with none (Administrator, farmers found by ID) each farmer's own area is read from their record.
    const area = region && zone && woreda && kebele ? { region: region.code, zone: zone.code, woreda: woreda.code, kebele: kebele.code } : undefined;
    if (!activePackageObj || (!area && !isAdmin)) return;
    setAdding(true);
    const result = await addFarmersToSegment(farmers, activePackageObj, area);
    setAdding(false);
    setChecking(false);
    setAddOpen(false);
    setNotice(describeAddResult(result, titleOf(addSegment)));
    // Also after a refusal: the package's criteria may have changed meanwhile, so they are read again.
    setReload((n) => n + 1);
  };

  // Same look as the My Teams table: S. No., the person (avatar, name, ID underneath), the Kebele with its Woreda
  // underneath, then the details, and a row menu.
  const farmerHref = (b: Row) => `/farmers/${encodeURIComponent(b.farmerId)}`;
  const columns: Column<Row>[] = [
    {
      key: "sno",
      header: "S. No.",
      align: "center",
      className: "w-12 sm:w-14 px-2 sm:px-3 text-center whitespace-nowrap",
      cell: (b) => <span className="text-[13px] font-medium text-slate-500">{(page - 1) * pageSize + visible.indexOf(b) + 1}</span>,
    },
    {
      key: "name",
      header: <FilterDropdown label="Farmer" allLabel="All farmers" options={farmerOptions} selected={filters.farmer} onApply={setFilter("farmer")} />,
      className: "whitespace-nowrap px-2.5 sm:px-3.5",
      cell: (b) => (
        <PersonCell
          name={b.name}
          hideAvatar
          subtitle={b.farmerId}
          renderName={(name) => (
            <Link href={farmerHref(b)} className="hover:text-brand-green" onClick={(e) => e.stopPropagation()}>
              {name}
            </Link>
          )}
        />
      ),
    },
    {
      key: "kebele",
      header: own.isFilter("kebele") ? <FilterDropdown label="Kebele" allLabel="All kebeles" options={kebeleOptions} selected={filters.kebele} onApply={setFilter("kebele")} /> : "Kebele",
      className: "px-2.5 sm:px-3.5 whitespace-nowrap",
      cell: (b) => (
        <span className="whitespace-nowrap text-[13px] font-medium text-ink leading-tight">
          {b.kebele}
          <span className="block text-[11.5px] font-normal text-muted">{b.woreda}</span>
        </span>
      ),
    },
    {
      key: "segment",
      align: "center",
      header: <FilterDropdown label="Packages" allLabel="All packages" options={segmentOptions} selected={filters.segment} onApply={setFilter("segment")} />,
      className: "px-2 sm:px-3 text-center whitespace-nowrap",
      cell: (b) => {
        const index = segmentList.findIndex((s) => s.name === b.segment);
        return <Pill tone={index < 0 ? "slate" : segmentLook(index).tone} className="font-semibold">{titleOf(b.segment)}</Pill>;
      },
    },
    { key: "linked", header: "Linked", align: "center", className: "px-2 sm:px-3 text-center whitespace-nowrap", cell: (b) => <span className="text-[13px] text-slate-700">{b.linkedAt}</span> },
    { key: "assignedBy", header: "Assigned by", className: "px-2.5 sm:px-3.5 whitespace-nowrap", cell: (b) => <span title={b.assignedById} className="text-[13px] text-slate-700">{b.assignedBy}</span> },
    {
      key: "actions",
      header: "Action",
      align: "center",
      className: "px-2.5 sm:px-4 text-center whitespace-nowrap",
      cell: (b) => (
        <div className="flex items-center justify-center" role="presentation" onClick={(e) => e.stopPropagation()}>
          <RowMenu openOnHover label={`Actions for ${b.name}`} items={[{ label: "View", icon: MENU_ICONS.view, href: farmerHref(b) }, { label: "Eligibility record", icon: MENU_ICONS.view, onSelect: () => setRecordFor(b) }]} />
        </div>
      ),
    },
  ];

  const loadError = links?.error ?? null;

  return (
    <>
      <PageHeader
        title="Model Farmers"
        description="Packages that link farmers to schemes. Adding a farmer here never changes their Farmer Registry record."
        actions={
          <>
          {isAdmin && (
            <Link
              href="/model-farmers/packages"
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-brand-green bg-white px-5 text-sm font-semibold text-brand-green shadow-xs transition-colors hover:bg-brand-wash sm:w-auto"
            >
              <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" aria-hidden="true">
                <path d="M12 5v14M5 12h14" />
              </svg>
              <span>Add Package</span>
            </Link>
          )}
          {!readOnly && (
            <Button
              variant="brand"
              size="md"
              className="w-full sm:w-auto px-5 gap-2 h-10 justify-center shadow-xs"
              onClick={openAdd}
              disabled={segmentList.length === 0}
            >
              <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" aria-hidden="true">
                <path d="M12 5v14M5 12h14" />
              </svg>
              <span>Add Model Farmer</span>
            </Button>
          )}
          </>
        }
      />

      {/* Segment cards */}
      {segments?.error ? (
        <Banner tone="error" title="Packages could not be loaded">{segments.error}</Banner>
      ) : segments && segmentList.length === 0 ? (
        <Banner tone="info">{isAdmin ? "No active packages yet. Use Add Package to create the first one." : "No active packages yet. An administrator creates them."}</Banner>
      ) : (
        <div className="flex items-stretch gap-2 sm:gap-3">
          {pagedCards && (
            <button
              type="button"
              aria-label="Previous packages"
              disabled={cardFrom === 0}
              onClick={() => setCardStart(Math.max(0, cardFrom - cardStep))}
              className="flex w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-white text-ink shadow-xs transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
            </button>
          )}
          <div className="grid min-w-0 flex-1 grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 sm:gap-4">
          {segmentList.slice(cardFrom, cardFrom + SEGMENT_PAGE).map((s, k) => {
            const i = cardFrom + k;
            const active = singleSegment === s.name;
            const look = segmentLook(i);
            const style = SEGMENT_STYLE[look.tone]!;
            return (
              <div key={s.name} className="relative flex">
              <button
                type="button"
                aria-pressed={active}
                onClick={() => toggleSegment(s.name)}
                className={cn(
                  "group relative flex w-full flex-col justify-between rounded-xl border border-l-4 border-line p-4 text-left shadow-xs transition-all hover:shadow-md cursor-pointer",
                  style.card,
                  active ? "ring-2 ring-brand-green/80 shadow-md bg-white" : "hover:-translate-y-0.5",
                )}
              >
                {/* Header row: Icon & Title on left, Count & Label on right */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl shadow-xs transition-transform group-hover:scale-105", style.tile)}>
                      <svg className="h-4.5 w-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        {SEGMENT_ICONS[look.icon]}
                      </svg>
                    </span>
                    <div className="min-w-0">
                      <span className="block text-[14.5px] font-semibold text-ink truncate group-hover:text-brand-green transition-colors">
                        {s.title || s.name}
                      </span>
                      <span className="block font-mono text-[11.5px] text-muted">{s.name}</span>
                    </div>
                  </div>

                  <div className="flex flex-col items-end shrink-0 pl-1">
                    <span className={cn("text-2xl sm:text-[26px] font-bold leading-none tracking-tight", style.count)}>
                      {s.farmer_beneficiary_count ?? 0}
                    </span>
                    <span className="mt-1 text-[10.5px] font-semibold text-muted uppercase tracking-wider">
                      {s.farmer_beneficiary_count === 1 ? "Farmer" : "Farmers"}
                    </span>
                  </div>
                </div>

                {/* Description text */}
                <div className="mt-3 flex-1 min-h-[36px]">
                  <p className="text-[12.5px] leading-relaxed text-slate-600 line-clamp-2" title={s.long_desc ?? undefined}>
                    {s.short_desc || "No package description."}
                  </p>
                </div>

                {/* Bottom status / click hint bar */}
                <div className="mt-3 flex items-center justify-between border-t border-line/60 pt-2.5 pr-24 text-xs">
                  <span className={cn("inline-flex items-center gap-1 font-medium text-[11.5px]", active ? "text-brand-green font-semibold" : "text-muted group-hover:text-ink")}>
                    {active ? (
                      <>
                        <svg className="h-3.5 w-3.5 text-brand-green" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round">
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                        <span>Filter active</span>
                      </>
                    ) : (
                      <span>Click to filter</span>
                    )}
                  </span>
                  {active && (
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10.5px] font-semibold text-brand-green">
                      Selected
                    </span>
                  )}
                </div>
              </button>
              {/* Beside the card's button, not inside it: a button cannot hold another one. */}
              <button type="button" onClick={() => setCriteriaFor(s)} className="absolute bottom-4 right-4 text-[11.5px] font-semibold text-brand-green hover:underline">
                View criteria
              </button>
              </div>
            );
          })}
          </div>
          {pagedCards && (
            <button
              type="button"
              aria-label="Next packages"
              disabled={cardFrom >= cardMax}
              onClick={() => setCardStart(Math.min(cardMax, cardFrom + cardStep))}
              className="flex w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-white text-ink shadow-xs transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 18l6-6-6-6" /></svg>
            </button>
          )}
        </div>
      )}

      {notice && <Banner tone={notice.tone} onDismiss={() => setNotice(null)}>{notice.text}</Banner>}

      <Card className="overflow-hidden p-0 shadow-card">
        {/* Toolbar, as on My Teams: the title with the count beside it, then search and filters. */}
        <div className="flex flex-col gap-3 px-3.5 py-3 sm:px-5 sm:py-4 md:flex-row md:items-center md:justify-between">
          <div className="flex shrink-0 items-center gap-2.5">
            <h2 className="whitespace-nowrap text-[15px] sm:text-[17px] font-semibold text-ink">{singleSegment ? titleOf(singleSegment) : "All Model Farmers"}</h2>
            {singleSegment && (
              <span className="inline-flex items-center rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-brand-green border border-brand-green/20">
                Filtered
              </span>
            )}
            {links && !linksLoading && !loadError && (
              <span className="text-[12.5px] sm:text-[13px] text-muted">{links.total.toLocaleString()} in your area</span>
            )}
          </div>
          <div className="flex items-center gap-2 sm:gap-3 w-full md:w-auto">
            <SearchInput
              value={query}
              onChange={setQuery}
              placeholder={SEARCH_PLACEHOLDER}
              className="flex-1 min-w-0 md:w-[260px] lg:w-[280px]"
            />
            <AdvancedFiltersButton
              activeCount={activeFilterCount}
              onClick={() => setIsFiltersOpen(true)}
              className="shrink-0 h-10 px-3 sm:px-4"
            />
          </div>
        </div>
        {loadError ? (
          <EmptyState tone="error" title="Model Farmers could not be loaded" hint={loadError} actionLabel="Try again" onAction={() => setReload((n) => n + 1)} />
        ) : (
          <DataTable
            itemLabel="Model Farmers"
            columns={columns}
            rows={linksLoading ? [] : visible}
            rowKey={(b) => b.id}
            minWidth="min-w-[980px] xl:min-w-full"
            paginate={false}
            showCount={false}
            state={linksLoading ? "loading" : "ready"}
            onRowClick={(b) => router.push(farmerHref(b))}
            emptyTitle={!links ? "Loading Model Farmers…" : activeFilterCount === 0 && !query.trim() ? "No Model Farmers yet" : "No Model Farmers match the selected filters"}
            emptyHint={!links ? undefined : activeFilterCount === 0 && !query.trim() ? (readOnly ? "Farmers linked to a package appear here." : "Use Add Model Farmer to link farmers to a package.") : "Clear a filter or try a different search (the search looks at this page)."}
          />
        )}

        {!loadError && links && !linksLoading && links.total > 0 && (
          <TablePagination
            page={page}
            pageSize={pageSize}
            total={links.total}
            itemLabel="Model Farmers"
            onPageChange={setPage}
            onPageSizeChange={(size: number) => {
              setPageSize(size);
              setPage(1);
            }}
          />
        )}

        <AdvancedFiltersDrawer
          isOpen={isFiltersOpen}
          onClose={() => setIsFiltersOpen(false)}
          fields={filterFields}
          filters={filters}
          showDateRange={false}
          onApply={(next) => applyFilters({ farmer: next.farmer ?? new Set(), kebele: next.kebele ?? new Set(), segment: next.segment ?? new Set() })}
        />
      </Card>

      <Modal
        isOpen={addOpen}
        onClose={() => !checking && setAddOpen(false)}
        title="Add Model Farmer"
        subtitle="Choose the area, then its farmers and the package"
        size="lg"
        bodyClassName="p-4 sm:p-6"
        icon={
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-brand-green/20 bg-emerald-50 text-brand-green shadow-sm">
            <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <line x1="19" y1="8" x2="19" y2="14" />
              <line x1="22" y1="11" x2="16" y2="11" />
            </svg>
          </div>
        }
        footer={
          <>
            <Button variant="outline" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="brand"
              onClick={() => setChecking(true)}
              disabled={addFarmers.size === 0 || !hasEligibility(activePackageObj) || (!addKebele && !isAdmin)}
              className="shadow-sm"
            >
              Check eligibility{addFarmers.size > 0 ? ` (${addFarmers.size})` : ""}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-5">
          <AreaPicker key={addKey} depth="kebele" required={!isAdmin} hideLocked idPrefix="ben" onChange={pickAddArea} />

          <FormField
            label={`Farmers${addFarmers.size > 0 ? ` (${addFarmers.size} selected)` : ""}`}
            htmlFor="ben-farmer"
            required
            hint={
              addKebele
                ? "Farmers of the chosen Kebele (Farmer Registry is the source of records)."
                : isAdmin
                  ? "Search by Farmer-ID or name in the whole Farmer Registry, or choose a Kebele first."
                  : "Choose the Kebele first."
            }
          >
            <div ref={pickerRef} className="relative flex flex-col gap-2">
              <button
                type="button"
                aria-expanded={pickerOpen}
                onClick={() => setPickerOpen((open) => !open)}
                disabled={!addKebele && !isAdmin}
                className={cn(
                  "disabled:cursor-not-allowed disabled:opacity-60",
                  "flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border bg-white px-3.5 py-2 text-left text-sm transition-all shadow-xs",
                  pickerOpen
                    ? "border-brand-green ring-2 ring-brand-green/15"
                    : "border-gray-200 hover:border-brand-green/70",
                )}
              >
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                  {addFarmers.size === 0 ? (
                    <div className="flex items-center gap-2 text-muted">
                      <svg className="h-4 w-4 shrink-0 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                        <circle cx="9" cy="7" r="4" />
                        <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                      </svg>
                      <span>Select farmers</span>
                    </div>
                  ) : (
                    <>
                      <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-brand-green border border-brand-green/20">
                        {addFarmers.size} selected
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {selectedFarmersList.slice(0, 2).map((f) => (
                          <span
                            key={f.id}
                            className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-800 border border-slate-200/60"
                          >
                            <span className="max-w-[120px] truncate sm:max-w-[160px]">{f.name}</span>
                            <span
                              role="button"
                              tabIndex={0}
                              onClick={(e) => {
                                e.stopPropagation();
                                togglePick(f);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.stopPropagation();
                                  togglePick(f);
                                }
                              }}
                              className="text-slate-400 hover:text-slate-600 cursor-pointer"
                              aria-label={`Remove ${f.name}`}
                            >
                              <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round">
                                <path d="M6 6l12 12M18 6L6 18" />
                              </svg>
                            </span>
                          </span>
                        ))}
                        {selectedFarmersList.length > 2 && (
                          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-muted">
                            +{selectedFarmersList.length - 2} more
                          </span>
                        )}
                      </div>
                    </>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1.5 text-muted">
                  {addFarmers.size > 0 && (
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={(e) => {
                        e.stopPropagation();
                        setAddFarmers(new Map());
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.stopPropagation();
                          setAddFarmers(new Map());
                        }
                      }}
                      className="flex h-5 w-5 items-center justify-center rounded-full hover:bg-slate-100 hover:text-ink transition-colors cursor-pointer"
                      title="Clear all"
                      aria-label="Clear all selected farmers"
                    >
                      <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round">
                        <path d="M6 6l12 12M18 6L6 18" />
                      </svg>
                    </span>
                  )}
                  <svg className={cn("h-4 w-4 transition-transform duration-200", pickerOpen && "rotate-180")} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M6 9l6 6 6-6" />
                  </svg>
                </div>
              </button>

              {pickerOpen && (
                <div className="flex flex-col overflow-hidden rounded-xl border border-line bg-white text-[14px] shadow-xl animate-fade-in">
                  {/* Select all header */}
                  <div className={cn("flex shrink-0 items-center justify-between border-b border-line px-3.5 py-2.5", allMatchesPicked ? "bg-emerald-50/50" : "bg-slate-50/70")}>
                    <label className="flex cursor-pointer items-center gap-2.5 text-sm font-semibold select-none">
                      <Checkbox checked={allMatchesPicked} onChange={togglePickAll} disabled={pickerMatches.length === 0} aria-label="Select all farmers" />
                      <span className={cn(allMatchesPicked ? "text-brand-green font-semibold" : "text-ink")}>
                        {farmerQuery.trim() ? "Select all shown matches" : pickerHasMore ? "Select all shown" : "Select all farmers"}
                      </span>
                    </label>
                    <div className="flex items-center gap-2">
                      {addFarmers.size > 0 && (
                        <button
                          type="button"
                          onClick={() => setAddFarmers(new Map())}
                          className="text-xs font-semibold text-brand-green hover:underline cursor-pointer"
                        >
                          Clear all
                        </button>
                      )}
                      <span className={cn("rounded-md px-2 py-0.5 text-xs font-semibold", allMatchesPicked ? "bg-emerald-100 text-brand-green" : "bg-line-soft text-slate-600")}>
                        {pickerList && pickerList.total > pickerMatches.length ? `${pickerMatches.length} of ${pickerList.total.toLocaleString()}` : pickerMatches.length} {(pickerList?.total ?? pickerMatches.length) === 1 ? "farmer" : "farmers"}
                      </span>
                    </div>
                  </div>

                  {/* Search box */}
                  <div className="shrink-0 border-b border-line bg-white p-2.5">
                    <div className="relative">
                      <svg className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
                        <circle cx="11" cy="11" r="7" />
                        <path d="M20 20l-3.5-3.5" />
                      </svg>
                      <input
                        id="ben-farmer"
                        type="text"
                        value={farmerQuery}
                        onChange={(e) => setFarmerQuery(e.target.value)}
                        placeholder="Search name, Farmer-ID or phone…"
                        aria-label="Search farmers by name, Farmer ID or phone"
                        className="h-9 w-full rounded-lg border border-zinc-200 bg-surface pl-9 pr-8 text-sm text-ink placeholder:text-muted focus:border-brand-green focus:bg-white focus:outline-none focus:ring-1 focus:ring-brand-green"
                      />
                      {farmerQuery && (
                        <button
                          type="button"
                          onClick={() => setFarmerQuery("")}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink cursor-pointer"
                          aria-label="Clear search"
                        >
                          <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round">
                            <path d="M6 6l12 12M18 6L6 18" />
                          </svg>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Farmers list */}
                  <ul className="max-h-[240px] min-h-0 overflow-y-auto overscroll-contain green-scrollbar divide-y divide-line-soft">
                    {pickerMatches.length === 0 || (pickerLoading && pickerPage === 1) ? (
                      <li className="px-4 py-8 text-center text-sm text-muted">
                        <div className="flex flex-col items-center justify-center gap-1">
                          <svg className="h-8 w-8 text-slate-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" aria-hidden="true">
                            <circle cx="11" cy="11" r="7" />
                            <path d="M20 20l-3.5-3.5" />
                          </svg>
                          {pickerLoading && pickerPage === 1 ? (
                            <p className="flex items-center gap-2 font-medium text-slate-600"><Spinner className="h-4 w-4" /> Loading farmers…</p>
                          ) : (
                            <>
                              <p className="font-medium text-slate-600">No farmers found</p>
                              <p className="text-xs text-muted">
                                {pickerList?.error ?? (pickerSearch ? `No matches for “${pickerSearch}”` : addKebele ? "No farmers in this Kebele" : "Type a Farmer-ID or name to search")}
                              </p>
                            </>
                          )}
                        </div>
                      </li>
                    ) : (
                      pickerMatches.map((f) => {
                        const isChecked = addFarmers.has(f.id);
                        return (
                          <li key={f.id}>
                            <label className={cn("flex cursor-pointer items-center gap-3 px-3.5 py-2.5 transition-colors select-none", isChecked ? "bg-emerald-50/40 hover:bg-emerald-50/70" : "hover:bg-slate-50")}>
                              <Checkbox checked={isChecked} onChange={() => togglePick(f)} aria-label={f.name} />
                              <FarmerAvatar name={f.name} avatar={f.avatar} />
                              <div className="flex min-w-0 flex-1 flex-col">
                                <span className={cn("truncate text-sm font-medium", isChecked ? "text-brand-green font-semibold" : "text-ink")}>
                                  {f.name}
                                </span>
                                <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                                  {f.regId && <span className="font-mono">{f.regId}</span>}
                                  {f.regId && f.phone && <span>•</span>}
                                  {f.phone && <span>{f.phone}</span>}
                                </div>
                              </div>
                              {f.kebele && (
                                <span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 border border-slate-200/60">
                                  {f.kebele}
                                </span>
                              )}
                            </label>
                          </li>
                        );
                      })
                    )}
                    {pickerMatches.length > 0 && (pickerHasMore || pickerList?.error) && (
                      <li className="px-3.5 py-2 text-center">
                        {pickerList?.error && <p className="mb-1 text-xs text-red-600">{pickerList.error}</p>}
                        <button
                          type="button"
                          onClick={() => (pickerList?.error ? setPickerRetry((n) => n + 1) : setPickerPage((n) => n + 1))}
                          disabled={pickerLoading}
                          className="inline-flex items-center gap-2 text-xs font-semibold text-brand-green hover:underline disabled:cursor-wait disabled:opacity-60 cursor-pointer"
                        >
                          {pickerLoading ? <><Spinner className="h-3.5 w-3.5" /> Loading…</> : pickerList?.error ? "Try again" : "Load more farmers"}
                        </button>
                      </li>
                    )}
                  </ul>

                  {/* Dropdown footer summary */}
                  <div className="flex shrink-0 items-center justify-between border-t border-line bg-surface/70 px-3.5 py-2">
                    <span className="text-xs font-medium text-muted">
                      {addFarmers.size === 0 ? "No farmers selected" : `${addFarmers.size} farmer${addFarmers.size > 1 ? "s" : ""} selected`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPickerOpen(false)}
                      className="rounded-lg bg-brand-green px-3.5 py-1 text-xs font-semibold text-white shadow-sm hover:bg-brand-green-hover transition-colors cursor-pointer"
                    >
                      Done
                    </button>
                  </div>
                </div>
              )}
            </div>
          </FormField>

          <FormField
            label="Package"
            htmlFor="ben-segment"
            required
            hint="The farmers are added with the Region, Zone, Woreda and Kebele chosen above."
          >
            <div className="flex flex-col gap-2.5">
              <Select id="ben-segment" value={addSegment} onChange={(e) => setAddSegment(e.target.value)}>
                {segmentList.map((s) => <option key={s.name} value={s.name}>{s.title || s.name}</option>)}
              </Select>
              {activePackageObj && (
                <div
                  className={cn(
                    "flex items-start gap-3 rounded-xl border border-line p-3 text-xs transition-all shadow-xs",
                    activePkgStyle ? activePkgStyle.card : "bg-surface/50",
                  )}
                >
                  <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", activePkgStyle ? activePkgStyle.tile : "bg-emerald-100 text-brand-green")}>
                    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      {activePkgLook ? SEGMENT_ICONS[activePkgLook.icon] : (
                        <path d="M11 20A7 7 0 019.8 6.1C15.5 5 17 4.5 19 2c1 2 2 4.2 2 8 0 5.5-4.8 10-10 10zM2 21c0-3 1.9-5.4 5.2-6" />
                      )}
                    </svg>
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-ink text-[13px]">{activePackageObj.title || activePackageObj.name}</div>
                    <p className="mt-0.5 text-muted leading-relaxed">
                      {activePackageObj.short_desc || "No package description provided."}
                    </p>
                    {!hasEligibility(activePackageObj) && <p className="mt-1 font-medium text-danger">{NO_CRITERIA_TEXT}</p>}
                  </div>
                </div>
              )}
            </div>
          </FormField>
        </div>
      </Modal>

      {checking && activePackageObj && (
        <EligibilityChecklist farmers={selectedFarmersList} segment={activePackageObj} saving={adding} onClose={() => setChecking(false)} onDone={(farmers) => void add(farmers)} />
      )}
      {criteriaFor && (
        <CriteriaDialog title="Eligibility criteria" subtitle={criteriaFor.title || criteriaFor.name} criteria={criteriaOf(criteriaFor.eligibility_criteria)} emptyText={NO_CRITERIA_TEXT} segment={criteriaFor} onClose={() => setCriteriaFor(null)} />
      )}
      {recordFor && (
        <CriteriaDialog
          title="Eligibility record"
          subtitle={`${recordFor.name} · ${titleOf(recordFor.segment)} · Added by ${recordFor.assignedBy} on ${recordFor.linkedAt}`}
          criteria={recordFor.confirmedCriteria}
          emptyText="Added before eligibility criteria were introduced."
          onClose={() => setRecordFor(null)}
        />
      )}
    </>
  );
}
