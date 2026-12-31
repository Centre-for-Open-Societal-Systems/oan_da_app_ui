"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Card } from "@/components/ui/Card";
import { Pill } from "@/components/ui/Pill";
import { SearchInput } from "@/components/ui/SearchInput";
import { Button } from "@/components/ui/Button";
import { Banner } from "@/components/ui/Banner";
import { EmptyState } from "@/components/ui/EmptyState";
import { Select } from "@/components/ui/Select";
import { PageLoader } from "@/components/ui/PageLoader";
import { TablePagination, usePagination } from "@/components/ui/TablePagination";
import { usePortalUser } from "@/features/auth";
import { useAuthStore } from "@/store/useAuthStore";
import { useScrollOverflow } from "@/components/ui/useScrollOverflow";
import { SegmentTabs } from "@/components/ui/SegmentTabs";
import {
  KB_STATUSES,
  KB_STATUS_TONE,
  canArchiveKbItem,
  canManageKbCategories,
  canWriteKnowledge,
  kbArchiveRights,
  seesArchivedKbItem,
  disabledKbCategoryIds,
  kbDate,
  listKbArticles,
  listKbCategories,
  listKbVideos,
  getKbVideo,
  useKbCategoryLabels,
  youtubeThumbnail,
  type KbArticleSummary,
  type KbCategoryOption,
  type KbStatus,
  type KbArchiveRights,
  type KbAudit,
  type KbVideo,
} from "@/features/communication";
import { matchesQuery } from "@/lib/search";
import { cn } from "@/lib/utils";
import { CreateKnowledgeModal, type KnowledgeKind } from "./CreateKnowledgeModal";
import { ArchiveKnowledgeModal } from "./ArchiveKnowledgeModal";
import { KbCategoriesModal } from "./KbCategoriesModal";

type Loaded<T> = { key: string; items: T[] } | { key: string; error: string };

export interface CategoryConfig {
  icon: string;
  label: string;
  className: string;
}

export const CATEGORY_TAG_MAP: Record<string, CategoryConfig> = {
  "crop production": {
    icon: "🌾",
    label: "Crop production",
    className: "border-emerald-300 bg-emerald-50 text-emerald-700",
  },
  "pest & disease": {
    icon: "🐛",
    label: "Pest & disease",
    className: "border-orange-200 bg-orange-50 text-orange-700",
  },
  "livestock": {
    icon: "🐄",
    label: "Livestock",
    className: "border-amber-300 bg-yellow-50 text-yellow-700",
  },
  "soil & water": {
    icon: "💧",
    label: "Soil & water",
    className: "border-blue-200 bg-blue-50 text-blue-700",
  },
  "markets & credit": {
    icon: "📊",
    label: "Markets & credit",
    className: "border-violet-200 bg-violet-50 text-violet-700",
  },
};

/**
 * An item's category, given by its label: items hold the category_id (KB-CAT-00001), so the page maps it once with
 * useKbCategoryLabels and passes the label in.
 */
export function CategoryTag({ label: category, className }: { label: string; className?: string }) {
  const norm = category.toLowerCase().trim();
  const config = CATEGORY_TAG_MAP[norm] ?? {
    icon: "🏷️",
    label: category,
    className: "border-slate-200 bg-slate-50 text-slate-700",
  };

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[12px] font-semibold tracking-tight shadow-2xs",
        config.className,
        className,
      )}
    >
      <span className="text-[13px] leading-none select-none" aria-hidden="true">
        {config.icon}
      </span>
      <span>{config.label}</span>
    </span>
  );
}

// Appendix C.5 Knowledge Base: articles and YouTube videos from the DA Services API. Supervisor and Admin add content
// (and see their drafts); a DA sees only Published items for their area. Draft and Archived items come from the backend
// only for their owner and the owner's DA Hierarchy team (backend PR #206). Of the Archived ones the lists keep, for
// the Admin, all of them, and for any other role only those that user archived (seesArchivedKbItem).
export function KnowledgeHub() {
  const role = useAuthStore((s) => s.role);
  const canCreate = canWriteKnowledge(role);
  const canAddCategory = canManageKbCategories(role);
  // The signed-in user's portal User, from /me only: an archived item is shown to the user who archived it (and to
  // the Admin). Right after a Keycloak sign-in the session's id is still the token's subject, which names no one here.
  const { userId: myUserId } = usePortalUser();
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [category, setCategory] = useState("");
  // The lists open on what is Published, articles and videos alike; Draft, Archived or all are picked in the filter.
  const [status, setStatus] = useState<KbStatus | "">("Published");
  const [isYoutube, setIsYoutube] = useState(false);
  const [viewMode, setViewMode] = useState<"grid" | "table">("grid");
  const [query, setQuery] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  /** Video open in the edit form (full record from GET /videos/{id}). */
  const [editingVideo, setEditingVideo] = useState<KbVideo | null>(null);
  const [archiving, setArchiving] = useState<KbVideo | null>(null);
  /** Category tabs: GET /knowledge-base/categories only (no hardcoded list). */
  const [categories, setCategories] = useState<KbCategoryOption[]>([]);
  /** Categories switched off: their articles and videos are hidden from those who do not manage categories (DA-558). */
  const [disabledCategories, setDisabledCategories] = useState<ReadonlySet<string>>(new Set());
  // The category tab strip and its Previous / Next arrows (shown only while some tabs are out of view).
  const tabsRef = useRef<HTMLDivElement>(null);
  const tabsScroll = useScrollOverflow(tabsRef, categories.length);
  // Bumped after a category is added, so the tabs read the list again.
  const [categoriesVersion, setCategoriesVersion] = useState(0);
  useEffect(() => {
    let live = true;
    void listKbCategories().then((c) => live && setCategories(c));
    void disabledKbCategoryIds().then((ids) => live && setDisabledCategories(ids));
    return () => {
      live = false;
    };
  }, [categoriesVersion]);
  const categoryLabel = useKbCategoryLabels(categoriesVersion);
  // What sits in a switched-off category is hidden from everyone but those who manage the categories (the Admin and
  // the Communications Officer), who still see it so the items can be found and the category switched on again.
  const inShownCategory = useCallback((categoryId: string) => canAddCategory || !disabledCategories.has(categoryId), [canAddCategory, disabledCategories]);

  const editVideo = (v: KbVideo) => {
    setActionError(null);
    getKbVideo(v.name).then(setEditingVideo, (err) => setActionError(err instanceof Error ? err.message : "Could not open the video."));
  };
  const [reload, setReload] = useState(0);
  const [articles, setArticles] = useState<Loaded<KbArticleSummary> | null>(null);
  const [videos, setVideos] = useState<Loaded<KbVideo> | null>(null);

  // Category and status are filtered by the API; the search box filters what was loaded. Articles and videos have the
  // same statuses: Draft, Published and Archived.
  const listStatus = status;
  const key = `${isYoutube ? "v" : "a"}|${category}|${canCreate ? listStatus : ""}|${reload}`;
  useEffect(() => {
    let live = true;
    const q = { category: category || undefined, status: canCreate && listStatus ? listStatus : undefined };
    const fail = (err: unknown) => ({ key, error: err instanceof Error ? err.message : "Could not load the Knowledge Base." });
    if (isYoutube) listKbVideos(q).then((p) => live && setVideos({ key, items: p.items }), (e) => live && setVideos(fail(e)));
    else listKbArticles(q).then((p) => live && setArticles({ key, items: p.items }), (e) => live && setArticles(fail(e)));
    return () => {
      live = false;
    };
  }, [key, isYoutube, category, listStatus, canCreate]);

  const current = isYoutube ? videos : articles;
  const loading = !current || current.key !== key;
  const error = !loading && "error" in current ? current.error : null;

  // Whether the caller may archive each Published video: the backend says so only on a list asked with
  // status=Published, so with another status picked that list is read beside the shown one, for its rights alone.
  const rightsKey = canCreate && isYoutube && listStatus !== "Published" ? `${category}|${reload}` : null;
  const [videoRights, setVideoRights] = useState<{ key: string; rights: KbArchiveRights } | null>(null);
  useEffect(() => {
    if (!rightsKey) return;
    let live = true;
    kbArchiveRights("video", category).then(
      (rights) => live && setVideoRights({ key: rightsKey, rights }),
      // Without them a Published video keeps its Archive button; the backend still decides on the request.
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [rightsKey, category]);
  const canArchive = (v: KbVideo) => canCreate && canArchiveKbItem(v, videoRights?.key === rightsKey ? videoRights.rights : null);

  // An Archived item is shown to the Admin, whoever archived it, and otherwise only to the user who archived it: not
  // to another role, nor to another user of the same role. Everything else is shown as the backend sends it.
  const shownArchived = useCallback((item: KbAudit & { status: KbStatus }) => item.status !== "Archived" || seesArchivedKbItem(item, { role, userId: myUserId }), [role, myUserId]);
  const visibleArticles = useMemo(() => (articles && "items" in articles ? articles.items.filter((a) => shownArchived(a) && inShownCategory(a.category) && matchesQuery(query, a, categoryLabel(a.category))) : []), [articles, query, categoryLabel, inShownCategory, shownArchived]);
  const visibleVideos = useMemo(() => (videos && "items" in videos ? videos.items.filter((v) => shownArchived(v) && inShownCategory(v.category) && matchesQuery(query, v.title, categoryLabel(v.category), v.description, v.source)) : []), [videos, query, categoryLabel, inShownCategory, shownArchived]);

  // Client-side pagination with rows-per-page dropdown (10, 25, 50) and number buttons for Cards & Table
  const { pageRows: paginatedArticles, paginationProps: articlePagination } = usePagination(visibleArticles, 10);
  const { pageRows: paginatedVideos, paginationProps: videoPagination } = usePagination(visibleVideos, 10);

  // Reset page to 1 when switching search, category, status, or youtube mode
  useEffect(() => {
    articlePagination.onPageChange(1);
    videoPagination.onPageChange(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, status, query, isYoutube]);

  const paginationProps = isYoutube ? videoPagination : articlePagination;
  const currentTotal = isYoutube ? visibleVideos.length : visibleArticles.length;

  const onSaved = (kind: KnowledgeKind, title: string, savedStatus: KbStatus, mode: "created" | "updated") => {
    setCreateOpen(false);
    setEditingVideo(null);
    const what = mode === "updated" ? "updated" : savedStatus === "Published" ? "published" : "saved as draft";
    setNotice(`${kind === "video" ? "Video" : "Article"} “${title}” ${what}.`);
    setIsYoutube(kind === "video");
    // The list moves to the status the item was saved with, so a new draft is not hidden behind the Published filter.
    setStatus(savedStatus);
    setReload((n) => n + 1);
  };

  return (
    <>
      {notice && <Banner tone="success" onDismiss={() => setNotice(null)}>{notice}</Banner>}
      {actionError && <Banner tone="error" onDismiss={() => setActionError(null)}>{actionError}</Banner>}
      {/* Articles and YouTube videos are separate lists, each with its own create button. */}
      <SegmentTabs<"articles" | "videos">
        label="Content type"
        className="rounded-xl"
        active={isYoutube ? "videos" : "articles"}
        onChange={(k) => setIsYoutube(k === "videos")}
        tabs={[
          { key: "articles", label: "Articles", icon: <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 016.5 17H20M6.5 2H20v20H6.5A2.5 2.5 0 014 19.5v-15A2.5 2.5 0 016.5 2z" /></svg> },
          { key: "videos", label: "YouTube Videos", icon: <svg className="h-4 w-5" viewBox="0 0 28 20" fill="none" aria-hidden="true"><rect width="28" height="20" rx="5" fill="#FF0000" /><polygon points="11,5 19,10 11,15" fill="#FFFFFF" /></svg> },
        ]}
      />
      <Card className="overflow-hidden p-0 shadow-card">
        {/* Category tabs: one scrolling row; Previous / Next arrows show when the categories do not all fit, so every
            category can be reached with a mouse too. */}
        <div className="border-b border-line">
          <div className="flex items-stretch border-b border-line bg-white">
          {tabsScroll.canPrev && (
            <TabScrollButton dir={-1} onClick={() => tabsScroll.scrollByPage(-1)} />
          )}
          <div
            ref={tabsRef}
            role="tablist"
            aria-label="Category"
            className="flex min-w-0 flex-1 items-center overflow-x-auto no-scrollbar scroll-smooth"
          >
            {[{ id: "", label: "All" }, ...categories].map((c) => {
              // The tab sends the category_id to the list calls and shows the label.
              const active = category === c.id;
              return (
                <button
                  key={c.id || "all"}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setCategory(c.id)}
                  className={cn(
                    "shrink-0 whitespace-nowrap px-4 sm:px-5 py-3 sm:py-3.5 text-[13px] sm:text-[14px] transition-colors border-b-2",
                    active
                      ? "-mb-px border-brand-green bg-brand-wash font-semibold text-brand-green"
                      : "border-transparent font-medium text-ink-soft hover:bg-surface hover:text-ink",
                  )}
                >
                  {c.label}
                </button>
              );
            })}
          </div>
          {tabsScroll.canNext && (
            <TabScrollButton dir={1} onClick={() => tabsScroll.scrollByPage(1)} />
          )}
          </div>

          {/* Responsive search & action toolbar: search and actions share a row from lg up; below that the actions get their
              own row and wrap, so Create Category and Create stay whole on a narrow window (DA-555). */}
          <div className="flex flex-col gap-2.5 p-3.5 sm:p-4 lg:flex-row lg:items-center lg:justify-between border-b border-line">
            <div className="w-full lg:w-[300px] xl:w-[340px] lg:shrink-0">
              <SearchInput
                value={query}
                onChange={setQuery}
                placeholder={isYoutube ? "Search videos…" : "Search articles…"}
                className="w-full [&_input]:w-full"
              />
            </div>

            <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-2.5 lg:justify-end">
              {/* View Mode Toggle: Grid (Cards) or Table */}
              <div className="inline-flex h-9 items-center rounded-lg border border-line bg-surface/70 p-0.5 shrink-0">
                <button
                  type="button"
                  aria-label="Grid view (Cards)"
                  title="Grid view (Cards)"
                  onClick={() => setViewMode("grid")}
                  className={cn(
                    "flex h-7.5 w-8 items-center justify-center rounded-md transition-colors",
                    viewMode === "grid"
                      ? "bg-white font-semibold text-brand-green shadow-xs"
                      : "text-muted hover:text-ink",
                  )}
                >
                  <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="3" width="7" height="7" rx="1.5" />
                    <rect x="14" y="3" width="7" height="7" rx="1.5" />
                    <rect x="14" y="14" width="7" height="7" rx="1.5" />
                    <rect x="3" y="14" width="7" height="7" rx="1.5" />
                  </svg>
                </button>
                <button
                  type="button"
                  aria-label="Table view"
                  title="Table view"
                  onClick={() => setViewMode("table")}
                  className={cn(
                    "flex h-7.5 w-8 items-center justify-center rounded-md transition-colors",
                    viewMode === "table"
                      ? "bg-white font-semibold text-brand-green shadow-xs"
                      : "text-muted hover:text-ink",
                  )}
                >
                  <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                    <line x1="3.75" y1="6.75" x2="20.25" y2="6.75" />
                    <line x1="3.75" y1="12" x2="20.25" y2="12" />
                    <line x1="3.75" y1="17.25" x2="20.25" y2="17.25" />
                  </svg>
                </button>
              </div>

              {canCreate && (
                <Select
                  aria-label="Status"
                  value={listStatus}
                  onChange={(e) => setStatus(e.target.value as KbStatus | "")}
                  className="h-9 w-auto min-w-[110px] sm:min-w-[120px] text-[12.5px] sm:text-[13px]"
                >
                  <option value="">All statuses</option>
                  {KB_STATUSES.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </Select>
              )}

              {/* Create Category: Communications Officer and Admin */}
              {canAddCategory && (
                <Button
                  type="button"
                  variant="brandOutline"
                  size="sm"
                  className="h-9 gap-1.5 px-3 sm:px-3.5 text-[12.5px] sm:text-[13px] shrink-0"
                  onClick={() => setCategoriesOpen(true)}
                  title="Categories are shared by articles and YouTube videos"
                >
                  <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" aria-hidden="true">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                  Create Category
                </Button>
              )}

              {/* Create the item of the open tab: an article, or a YouTube video */}
              {canCreate && (
                <Button
                  type="button"
                  variant="brand"
                  size="sm"
                  className="h-9 gap-1.5 px-3 sm:px-3.5 text-[12.5px] sm:text-[13px] shrink-0"
                  onClick={() => setCreateOpen(true)}
                >
                  <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" aria-hidden="true">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                  {isYoutube ? "Add YouTube Video" : "Create Article"}
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* Content area */}
        {loading ? (
          <PageLoader label={isYoutube ? "Loading videos…" : "Loading articles…"} />
        ) : error ? (
          <EmptyState
            tone="error"
            title="Could not load the Knowledge Base"
            hint={error}
            actionLabel="Try again"
            onAction={() => setReload((n) => n + 1)}
          />
        ) : isYoutube ? (
          visibleVideos.length === 0 ? (
            <EmptyState
              title="No videos yet"
              hint={query ? "Try another search term." : canCreate ? "Use Add YouTube Video to link the first video." : "Videos published for your area will appear here."}
            />
          ) : viewMode === "grid" ? (
            /* Video Cards Grid */
            <div className="grid grid-cols-1 gap-4 sm:gap-5 p-4 sm:p-5 sm:grid-cols-2 lg:grid-cols-3">
              {paginatedVideos.map((v) => (
                <VideoCard
                  key={v.name}
                  video={v}
                  categoryLabel={categoryLabel(v.category)}
                  showStatus={canCreate}
                  onEdit={canCreate ? () => editVideo(v) : undefined}
                  onArchive={canArchive(v) ? () => setArchiving(v) : undefined}
                />
              ))}
            </div>
          ) : (
            /* Video Table View */
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left min-w-[860px]">
                <thead>
                  <tr className="border-b border-line bg-surface text-[13px] font-semibold text-slate-500">
                    <th className="w-16 px-4 py-3 text-center">S.No.</th>
                    <th className="px-4 py-3">Video</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Source</th>
                    <th className="px-4 py-3">Published on</th>
                    {canCreate && <th className="px-4 py-3">Status</th>}
                    <th className="px-4 py-3 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="text-[13.5px] text-slate-700">
                  {paginatedVideos.map((v, index) => {
                    const sNo = (videoPagination.page - 1) * videoPagination.pageSize + index + 1;
                    const thumb = youtubeThumbnail(v);
                    return (
                      <tr key={v.name} className="border-b border-line-soft transition-colors last:border-b-0 hover:bg-surface/60">
                        <td className="px-4 py-3 text-center font-medium text-slate-500">{sNo}</td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3 min-w-[240px] max-w-[380px]">
                            <a
                              href={v.youtube_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="group/thumb relative h-10 w-16 shrink-0 overflow-hidden rounded-md bg-surface border border-line"
                            >
                              {thumb && (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={thumb} alt="" className="h-full w-full object-cover transition-transform group-hover/thumb:scale-105" />
                              )}
                              <div className="absolute inset-0 flex items-center justify-center bg-black/30 group-hover/thumb:bg-black/45">
                                <svg className="h-3.5 w-3.5 text-white" viewBox="0 0 24 24" fill="currentColor">
                                  <path d="M8 5.14v13.72a1 1 0 001.5.86l11.04-6.86a1 1 0 000-1.72L9.5 4.28A1 1 0 008 5.14z" />
                                </svg>
                              </div>
                            </a>
                            <div className="min-w-0 flex-1">
                              <a
                                href={v.youtube_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="line-clamp-1 font-semibold text-ink hover:text-red-600 transition-colors"
                                title={v.title}
                              >
                                {v.title}
                              </a>
                              {v.description && (
                                <p className="line-clamp-1 text-[12px] text-ink-soft mt-0.5" title={v.description}>
                                  {v.description}
                                </p>
                              )}
                              {canCreate && v.owner_full_name && <p className="line-clamp-1 text-[11.5px] text-muted mt-0.5">Created by {v.owner_full_name}</p>}
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <CategoryTag label={categoryLabel(v.category)} />
                        </td>
                        <td className="px-4 py-3 text-[13px] text-slate-600">
                          {v.source || "YouTube"}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-[13px] text-slate-600">
                          {kbDate(v.published_on)}
                        </td>
                        {canCreate && (
                          <td className="px-4 py-3 whitespace-nowrap">
                            <Pill tone={KB_STATUS_TONE[v.status]} dot className="text-[12px] px-2.5 py-0.5">{v.status}</Pill>
                          </td>
                        )}
                        <td className="px-4 py-3 text-center">
                          <div className="inline-flex items-center gap-1.5">
                            <a
                              href={v.youtube_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-[12px] font-semibold text-red-600 transition-colors hover:bg-red-100"
                            >
                              Watch
                              <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 6H5.25A2.25 2.25 0 003 8.25v10.5A2.25 2.25 0 005.25 21h10.5A2.25 2.25 0 0018 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25" />
                              </svg>
                            </a>
                            {canCreate && (
                              <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-[12px]" onClick={() => editVideo(v)}>
                                Edit
                              </Button>
                            )}
                            {/* Archive only where the backend lets the caller: their own items and their team's. */}
                            {canArchive(v) && (
                              <Button
                                type="button"
                                variant={v.status === "Archived" ? "brandOutline" : "dangerOutline"}
                                size="sm"
                                className="h-7 px-2 text-[12px]"
                                onClick={() => setArchiving(v)}
                              >
                                {v.status === "Archived" ? "Restore" : "Archive"}
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : visibleArticles.length === 0 ? (
          <EmptyState
            title="No articles yet"
            hint={query || category ? "Try another category or search term." : canCreate ? "Use Create Article to write the first article." : "Articles published for your area will appear here."}
          />
        ) : viewMode === "grid" ? (
          /* Article Cards Grid with Visual Balance and Uniform Heights */
          <div className="grid grid-cols-1 gap-4 sm:gap-5 p-4 sm:p-5 sm:grid-cols-2 lg:grid-cols-3">
            {paginatedArticles.map((a) => (
              <Link
                key={a.name}
                href={`/knowledge/${encodeURIComponent(a.name)}`}
                className="group flex flex-col rounded-2xl border border-line bg-white p-4 sm:p-5 shadow-xs transition-all duration-200 hover:border-brand-green/40 hover:shadow-md hover:-translate-y-0.5"
              >
                {/* Top Badges */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <CategoryTag label={categoryLabel(a.category)} />
                  </div>
                  {/* Every status for the officers who publish, Published included, at the right end, so a published
                      article that has not gone out by SMS yet reads as such next to the "0 SMS sent" below. */}
                  {canCreate && (
                    <Pill tone={KB_STATUS_TONE[a.status]} className="shrink-0 text-[12px] px-2.5 py-0.5">{a.status}</Pill>
                  )}
                </div>

                {/* Title: exactly 2 lines height (44px) so all cards start summary at the same level */}
                <h3
                  className="mt-3 h-[44px] text-[16px] sm:text-[16.5px] font-bold leading-snug tracking-tight text-ink group-hover:text-brand-green transition-colors line-clamp-2"
                  title={a.title}
                >
                  {a.title}
                </h3>

                {/* Summary: exactly 2 lines height (42px) so divider & footer sit at identical level on every card */}
                <p
                  className="mt-1.5 h-[42px] text-[13px] sm:text-[13.5px] leading-[21px] text-ink-soft line-clamp-2"
                  title={a.summary || ""}
                >
                  {a.summary || "No summary provided for this article."}
                </p>

                {/* Footer: Calendar/Date on left, the SMS sends count on right (grey while none were sent) */}
                <div className="mt-4 flex items-center justify-between border-t border-line-soft pt-3.5 text-[12.5px] text-muted">
                  <div className="flex items-center gap-1.5 min-w-0 truncate text-slate-500">
                    <svg className="h-3.5 w-3.5 shrink-0 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="4" width="18" height="18" rx="2" />
                      <line x1="16" y1="2" x2="16" y2="6" />
                      <line x1="8" y1="2" x2="8" y2="6" />
                      <line x1="3" y1="10" x2="21" y2="10" />
                    </svg>
                    <span className="truncate">
                      {a.source ? `${a.source} • ` : ""}
                      <span className="whitespace-nowrap">{kbDate(a.published_on)}</span>
                    </span>
                  </div>
                  <SmsSentBadge count={a.send_count ?? 0} />
                </div>
              </Link>
            ))}
          </div>
        ) : (
          /* Article Table View */
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left min-w-[860px]">
              <thead>
                <tr className="border-b border-line bg-surface text-[13px] font-semibold text-slate-500">
                  <th className="w-16 px-4 py-3 text-center">S.No.</th>
                  <th className="px-4 py-3">Article</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Published on</th>
                  <th className="px-4 py-3">SMS sent</th>
                  {canCreate && <th className="px-4 py-3">Status</th>}
                  <th className="px-4 py-3 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="text-[13.5px] text-slate-700">
                {paginatedArticles.map((a, index) => {
                  const sNo = (articlePagination.page - 1) * articlePagination.pageSize + index + 1;
                  return (
                    <tr key={a.name} className="border-b border-line-soft transition-colors last:border-b-0 hover:bg-surface/60">
                      <td className="px-4 py-3.5 text-center font-medium text-slate-500">{sNo}</td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-col min-w-[240px] max-w-[380px]">
                          <Link
                            href={`/knowledge/${encodeURIComponent(a.name)}`}
                            className="font-semibold text-[14px] text-ink hover:text-brand-green line-clamp-1 transition-colors"
                            title={a.title}
                          >
                            {a.title}
                          </Link>
                          {a.summary && (
                            <p className="mt-0.5 text-[12px] text-ink-soft line-clamp-1" title={a.summary}>
                              {a.summary}
                            </p>
                          )}
                          {canCreate && a.owner_full_name && <p className="mt-0.5 text-[11.5px] text-muted line-clamp-1">Created by {a.owner_full_name}</p>}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <CategoryTag label={categoryLabel(a.category)} />
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap text-[13px] text-slate-600">
                        {kbDate(a.published_on)}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <SmsSentBadge count={a.send_count ?? 0} />
                      </td>
                      {canCreate && (
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <Pill tone={KB_STATUS_TONE[a.status]} dot className="text-[12px] px-2.5 py-0.5">{a.status}</Pill>
                        </td>
                      )}
                      <td className="px-4 py-3.5 text-center whitespace-nowrap">
                        <Link
                          href={`/knowledge/${encodeURIComponent(a.name)}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-[12.5px] font-semibold text-brand-green transition-colors hover:border-brand-green/40 hover:bg-brand-wash"
                        >
                          View
                          <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3" />
                          </svg>
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Client-side TablePagination for Card View & Table View */}
        {currentTotal > 0 && !loading && !error && (
          <TablePagination
            {...paginationProps}
            itemLabel={isYoutube ? "videos" : "articles"}
          />
        )}
      </Card>

      {canAddCategory && categoriesOpen && (
        <KbCategoriesModal onClose={() => setCategoriesOpen(false)} onChanged={() => setCategoriesVersion((n) => n + 1)} />
      )}
      {canCreate && createOpen && <CreateKnowledgeModal isOpen initialKind={isYoutube ? "video" : "article"} onClose={() => setCreateOpen(false)} onSaved={onSaved} />}
      {canCreate && editingVideo && <CreateKnowledgeModal key={editingVideo.name} isOpen editing={{ kind: "video", video: editingVideo }} onClose={() => setEditingVideo(null)} onSaved={onSaved} />}
      {canCreate && archiving && (
        <ArchiveKnowledgeModal
          kind="video"
          name={archiving.name}
          title={archiving.title}
          restore={archiving.status === "Archived"}
          onClose={() => setArchiving(null)}
          onDone={(s) => {
            setNotice(`Video “${archiving.title}” ${s === "Archived" ? "archived" : "restored"}.`);
            setArchiving(null);
            setReload((n) => n + 1);
          }}
        />
      )}
    </>
  );
}

function VideoCard({ video: v, categoryLabel, showStatus, onEdit, onArchive }: { video: KbVideo; categoryLabel: string; showStatus: boolean; onEdit?: () => void; onArchive?: () => void }) {
  const thumb = youtubeThumbnail(v);
  return (
    <article className="group flex flex-col justify-between overflow-hidden rounded-2xl border border-line bg-white shadow-xs transition-all duration-300 hover:border-brand-border hover:shadow-md">
      {/* Cover: 16:9 aspect ratio */}
      <a href={v.youtube_url} target="_blank" rel="noopener noreferrer" tabIndex={-1} aria-hidden="true" className="relative block aspect-video w-full overflow-hidden bg-slate-100">
        {thumb && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={thumb} alt="" className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-105" />
        )}
        <span className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/10 to-transparent" />
        <span className="absolute left-3 top-3 flex gap-1.5">
          <CategoryTag label={categoryLabel} className="shadow-xs backdrop-blur" />
          {showStatus && v.status !== "Published" && <span className="rounded-full bg-white/95 px-2.5 py-1 text-[11.5px] font-semibold text-amber-700 shadow-xs backdrop-blur">{v.status}</span>}
        </span>
        <span className="absolute left-1/2 top-1/2 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white/95 text-red-600 shadow-md backdrop-blur transition-all duration-300 group-hover:scale-110 group-hover:bg-red-600 group-hover:text-white">
          <svg className="ml-0.5 h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M8 5.14v13.72a1 1 0 001.5.86l11.04-6.86a1 1 0 000-1.72L9.5 4.28A1 1 0 008 5.14z" />
          </svg>
        </span>
        <span className="absolute bottom-2 right-2.5 text-[10.5px] font-medium text-white/90 drop-shadow">{v.source ? `${v.source} • ` : ""}{kbDate(v.published_on)}</span>
      </a>

      <div className="flex flex-1 flex-col justify-between p-4 sm:p-5">
        <div>
          <h3 className="line-clamp-2 h-[44px] text-[15.5px] sm:text-[16px] font-bold leading-snug tracking-tight text-ink group-hover:text-brand-green transition-colors" title={v.title}>{v.title}</h3>
          <p className="mt-1.5 line-clamp-2 h-[40px] text-[13px] leading-[20px] text-ink-soft" title={v.description || ""}>{v.description}</p>
        </div>
        <div className="mt-3.5">
          <a
            href={v.youtube_url}
            target="_blank"
            rel="noopener noreferrer"
            className="group/cta relative inline-flex h-9 w-full items-center justify-between rounded-xl border border-brand-border bg-brand-mint pl-3 pr-2 text-[13px] font-semibold text-brand-green transition-colors duration-200 hover:border-brand-green hover:bg-brand-green hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-green/40"
          >
            <span className="inline-flex items-center gap-2">
              <svg className="h-4 w-5 shrink-0" viewBox="0 0 28 20" fill="none" aria-hidden="true">
                <rect width="28" height="20" rx="5" fill="#FF0000" />
                <polygon points="11,5 19,10 11,15" fill="#FFFFFF" />
              </svg>
              Watch on YouTube
            </span>
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-white text-brand-green transition-transform duration-200 group-hover/cta:translate-x-0.5">
              <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M7 17L17 7M8 7h9v9" />
              </svg>
            </span>
            <span className="sr-only">(opens in a new tab)</span>
          </a>
          {(onEdit || onArchive) && (
            <div className="mt-3 flex gap-2 border-t border-line-soft pt-3">
              {onEdit && (
                <Button type="button" variant="outline" size="sm" className="flex-1 h-8 text-[12px] gap-1.5" onClick={onEdit}>
                  <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4 12.5-12.5z" /></svg>
                  Edit
                </Button>
              )}
              {onArchive && (
                <Button type="button" variant={v.status === "Archived" ? "brandOutline" : "dangerOutline"} size="sm" className="flex-1 h-8 text-[12px] gap-1.5" onClick={onArchive}>
                  <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 8v13H3V8M1 3h22v5H1zM10 12h4" /></svg>
                  {v.status === "Archived" ? "Restore" : "Archive"}
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

/** How many times the article went out by SMS (send_count): green once sent, grey while it has not been sent. */
function SmsSentBadge({ count }: { count: number }) {
  return (
    <span
      className={
        count > 0
          ? "shrink-0 whitespace-nowrap rounded-full border border-brand-border/60 bg-brand-mint px-2.5 py-0.5 text-[12px] font-semibold text-brand-green"
          : "shrink-0 whitespace-nowrap rounded-full border border-line bg-surface px-2.5 py-0.5 text-[12px] font-semibold text-slate-500"
      }
    >
      {count.toLocaleString()} SMS sent
    </span>
  );
}

/** Previous / Next arrow at an end of the category tab strip; scrolls it about one visible width. */
function TabScrollButton({ dir, onClick }: { dir: -1 | 1; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={dir < 0 ? "Previous categories" : "Next categories"}
      title={dir < 0 ? "Previous" : "Next"}
      className={cn(
        "flex w-10 shrink-0 items-center justify-center bg-white text-slate-500 transition-colors hover:bg-surface hover:text-brand-green focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-green/40",
        dir < 0 ? "border-r border-line shadow-[4px_0_8px_-6px_rgba(0,0,0,0.18)]" : "border-l border-line shadow-[-4px_0_8px_-6px_rgba(0,0,0,0.18)]",
      )}
    >
      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={dir < 0 ? "M15 18l-6-6 6-6" : "M9 18l6-6-6-6"} />
      </svg>
    </button>
  );
}
