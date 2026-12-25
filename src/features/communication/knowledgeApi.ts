import { authRequest } from "@/features/auth";
import { getMasterData } from "@/features/masterData";
import type { PillTone } from "@/components/ui/Pill";
import type { Article } from "./data";

// Knowledge Base API (DA Services): /da-services/knowledge-base/articles and /videos.
// Readers (DA) get only Published items whose audience covers them; writers (Supervisor, Admin) get every status.

export type KbStatus = "Draft" | "Published" | "Archived";
export const KB_STATUSES: KbStatus[] = ["Draft", "Published", "Archived"];
export const KB_STATUS_TONE: Record<KbStatus, PillTone> = { Draft: "amber", Published: "green", Archived: "slate" };

/** Language codes the API uses on `languages[].language`. */
export const KB_LANGUAGES = { en: "EN", am: "አማ" } as const;

/**
 * Who may create, edit and archive articles and videos. The Communications Officer manages them like the Admin, but the
 * backend still treats that role as read only (knowledge_base/common.py on develop), so their saves get a 403 until it does.
 */
export const canWriteKnowledge = (role: string | null | undefined) => role === "Supervisor" || role === "Executive" || role === "Admin" || role === "CommsOfficer";

/** Who may add KB Categories: the Communications Officer and the Admin (write + create on the KB Category DocType). */
export const canManageKbCategories = (role: string | null | undefined) => role === "Admin" || role === "CommsOfficer";

export interface KbAudienceScope {
  region?: string | null;
  zone?: string | null;
  woreda?: string | null;
  /** Sent by the form; the dev backend does not store it yet (2026-11-12). */
  kebele?: string | null;
}

/** One row of GET /knowledge-base/articles. */
/**
 * Who created an article or video and who last changed it (backend PR #206), on every list row and detail. The full
 * names are null when the User has none.
 */
export interface KbAudit {
  owner?: string | null;
  owner_full_name?: string | null;
  modified?: string | null;
  modified_by?: string | null;
  modified_by_full_name?: string | null;
  /**
   * Whether the caller may archive the item: sent only on the rows of a list asked with status=Published (true when
   * the caller writes and the item is their own or their DA Hierarchy team's). Not sent otherwise.
   */
  can_archive?: boolean;
}

export interface KbArticleSummary extends KbAudit {
  name: string;
  title: string;
  summary: string | null;
  category: string;
  source: string | null;
  published_on: string | null;
  /** When the item was created (Frappe `creation`), e.g. a draft saved days before it is published. Sent once the backend adds it. */
  creation?: string | null;
  status: KbStatus;
  /** Language codes with a version, e.g. ["EN", "አማ"]. */
  languages: string[];
  send_count: number;
}

export interface KbArticleLanguage {
  language: string;
  title: string;
  summary?: string | null;
  /** HTML. */
  body?: string | null;
}

/** GET /knowledge-base/articles/{name}. */
export interface KbArticle extends Omit<KbArticleSummary, "languages"> {
  languages: KbArticleLanguage[];
  audience_scopes: KbAudienceScope[];
  modified?: string;
}

export interface KbVideo extends KbAudit {
  name: string;
  title: string;
  description: string | null;
  youtube_url: string;
  youtube_id?: string | null;
  thumbnail?: string | null;
  category: string;
  source: string | null;
  published_on: string | null;
  /** When the item was created (Frappe `creation`). Sent once the backend adds it. */
  creation?: string | null;
  status: KbStatus;
  audience_scopes?: KbAudienceScope[];
}

export interface KbPage<T> {
  items: T[];
  total: number;
}

interface ListResponse<T> {
  data: T[];
  meta: { count: number; total: number; limit: number; start: number };
}

export interface KbListQuery {
  category?: string;
  search?: string;
  status?: KbStatus;
  language?: string;
  limit?: number;
  start?: number;
}

function listQuery({ category, search, status, language, limit = 100, start = 0 }: KbListQuery): string {
  const q = new URLSearchParams({ limit: String(limit), start: String(start) });
  if (category) q.set("category", category);
  if (search?.trim()) q.set("search", search.trim());
  if (status) q.set("status", status);
  if (language) q.set("language", language);
  return q.toString();
}

const BASE = "/da-services/knowledge-base";

export async function listKbArticles(query: KbListQuery = {}): Promise<KbPage<KbArticleSummary>> {
  const res = await authRequest<ListResponse<KbArticleSummary>>(`${BASE}/articles?${listQuery({ language: KB_LANGUAGES.en, ...query })}`);
  return { items: res.data ?? [], total: res.meta?.total ?? res.data?.length ?? 0 };
}

/**
 * Whether the caller may archive each Published item of a list: `can_archive` by item name. A Draft or Archived item
 * is not in it: the backend lists those only to their owner and the owner's team, who may archive or restore them.
 */
export type KbArchiveRights = ReadonlyMap<string, boolean>;

const rightsOf = (items: (KbAudit & { name: string })[]): KbArchiveRights =>
  new Map(items.filter((i) => typeof i.can_archive === "boolean").map((i) => [i.name, i.can_archive as boolean]));

/** The archive rights on the Published articles or videos of a category (all when none): the list asked with status=Published. */
export async function kbArchiveRights(kind: "article" | "video", category?: string): Promise<KbArchiveRights> {
  const q: KbListQuery = { category: category || undefined, status: "Published" };
  return rightsOf((kind === "video" ? await listKbVideos(q) : await listKbArticles(q)).items);
}

/**
 * Whether a writer may archive (or restore) `item`. A Published one: as the backend says (its own `can_archive`, else
 * the one read for the list); allowed while that is not known (an older backend sends none). A Draft or Archived one is
 * shown only to those who may.
 */
export const canArchiveKbItem = (item: KbAudit & { name: string; status: KbStatus }, rights?: KbArchiveRights | null): boolean =>
  item.status !== "Published" || (item.can_archive ?? rights?.get(item.name) ?? true);

/**
 * Whether an Archived item is shown to the signed-in user: the Admin sees every archived item; anyone else only the
 * ones they archived themselves (the item's last change is the archiving, so `modified_by`; its `owner` when the
 * backend sends no `modified_by`). An item that names neither (an older backend) is shown to the Admin only.
 */
export function seesArchivedKbItem(item: KbAudit, viewer: { role: string | null | undefined; userId: string | null | undefined }): boolean {
  if (viewer.role === "Admin") return true;
  const by = item.modified_by || item.owner;
  return !!by && !!viewer.userId && by.toLowerCase() === viewer.userId.toLowerCase();
}

export async function getKbArticle(name: string): Promise<KbArticle> {
  const res = await authRequest<{ data: KbArticle }>(`${BASE}/articles/${encodeURIComponent(name)}`);
  return res.data;
}

/** A channel of Send to Farmers. Either or both; Telegram reaches the farmers whose phone is linked to the bot. */
export type KbSendChannel = "sms" | "telegram";

export interface KbSendToFarmersInput {
  /** The message: with SMS, one SMS part (160 characters, or 70 with Amharic text); Telegram only, up to 4096. */
  message: string;
  /** One of the article's language versions (KB_LANGUAGES). */
  language: string;
  channels: KbSendChannel[];
  /** The area: the lowest level named, with the levels above it. None is the sender's whole area. */
  region?: string;
  zone?: string;
  woreda?: string;
  kebele?: string;
}

export interface KbSendRequest {
  sendRequestId: string;
  deliveryStatus: string;
}

/**
 * POST /knowledge-base/articles/{id}/send-to-farmers: records the send as a KB Send Request; a background job reaches
 * the farmers. Only a Published article can be sent. The backend refuses a message longer than its channels allow, and an
 * area outside the sender's own.
 */
export async function sendKbArticleToFarmers(articleId: string, input: KbSendToFarmersInput): Promise<KbSendRequest> {
  const area = Object.fromEntries((["region", "zone", "woreda", "kebele"] as const).filter((l) => input[l]).map((l) => [l, input[l]]));
  const body = { message: input.message.trim(), language: input.language, channels: input.channels, ...area };
  const res = await authRequest<{ data: { send_request_id: string; delivery_status: string } }>(
    `${BASE}/articles/${encodeURIComponent(articleId)}/send-to-farmers`,
    { method: "POST", body },
  );
  return { sendRequestId: res.data.send_request_id, deliveryStatus: res.data.delivery_status };
}

export interface KbArticleInput {
  title: string;
  summary?: string;
  category: string;
  source?: string;
  /** The day it was published; null clears it (an item moved back to draft). */
  published_on?: string | null;
  status: KbStatus;
  languages: KbArticleLanguage[];
  audience_scopes: KbAudienceScope[];
}

export async function createKbArticle(input: KbArticleInput): Promise<KbArticle> {
  const res = await authRequest<{ data: KbArticle }>(`${BASE}/articles`, { method: "POST", body: input });
  return res.data;
}

/** PATCH: send only the keys to change; `languages` / `audience_scopes` replace the whole table. */
export async function updateKbArticle(name: string, patch: Partial<KbArticleInput>): Promise<KbArticle | undefined> {
  const res = await authRequest<{ data?: KbArticle }>(`${BASE}/articles/${encodeURIComponent(name)}`, { method: "PATCH", body: patch });
  return res?.data;
}

/** Archive instead of delete (status → Archived); restoring sets it back to Draft. */
export const setKbArticleStatus = (name: string, status: KbStatus) => updateKbArticle(name, { status });

export async function getKbVideo(name: string): Promise<KbVideo> {
  const res = await authRequest<{ data: KbVideo }>(`${BASE}/videos/${encodeURIComponent(name)}`);
  return res.data;
}

export async function listKbVideos(query: KbListQuery = {}): Promise<KbPage<KbVideo>> {
  const res = await authRequest<ListResponse<KbVideo>>(`${BASE}/videos?${listQuery(query)}`);
  return { items: res.data ?? [], total: res.meta?.total ?? res.data?.length ?? 0 };
}

export interface KbVideoInput {
  title: string;
  description?: string;
  youtube_url: string;
  category: string;
  source?: string;
  /** The day it was published; null clears it (an item moved back to draft). */
  published_on?: string | null;
  status: KbStatus;
  audience_scopes: KbAudienceScope[];
}

export async function createKbVideo(input: KbVideoInput): Promise<KbVideo> {
  const res = await authRequest<{ data: KbVideo }>(`${BASE}/videos`, { method: "POST", body: input });
  return res.data;
}

export async function updateKbVideo(name: string, patch: Partial<KbVideoInput>): Promise<KbVideo | undefined> {
  const res = await authRequest<{ data?: KbVideo }>(`${BASE}/videos/${encodeURIComponent(name)}`, { method: "PATCH", body: patch });
  return res?.data;
}

export const setKbVideoStatus = (name: string, status: KbStatus) => updateKbVideo(name, { status });

/**
 * One KB Category (backend PR #137, docs/knowledge-base-integration.md). `category_id` is the document name and stable
 * key (KB-CAT-00001; categories made before the autoname change keep their old name). `category_name` is the unique
 * label people read. Articles and videos store the `category_id` in their `category`.
 */
export interface KbCategory {
  category_id: string;
  category_name: string;
  category_name_am?: string | null;
  color?: string | null;
  sort_order?: number | null;
  /** Frappe Check: 1 shows the category as a tab. */
  enabled?: 0 | 1 | boolean | null;
}

/** A category row reads as enabled unless it says 0 / false. */
export const isKbCategoryEnabled = (c: Pick<KbCategory, "enabled">) => c.enabled !== 0 && c.enabled !== false;

/** A category as a tab / dropdown option: `id` is sent to the API (category_id), `label` is shown. */
export interface KbCategoryOption {
  id: string;
  label: string;
}

/** Body of POST /knowledge-base/categories: category_name is required, the rest optional. The server assigns category_id. */
export interface KbCategoryInput {
  category_name: string;
  category_name_am?: string;
  sort_order?: number;
  /** 1 = shown as a tab (the DocType's default), 0 = hidden. */
  enabled?: 0 | 1;
}

/**
 * GET /da-services/knowledge-base/categories as rows, read fresh each time, in sort_order then name. Without `enabled`
 * every category comes back (the Create Category table); `enabled: 1` gives only the shown ones.
 */
export async function listKbCategoryRows({ enabled }: { enabled?: 0 | 1 } = {}): Promise<KbCategory[]> {
  const res = await authRequest<{ data?: KbCategory[] | null }>(`${BASE}/categories${enabled === undefined ? "" : `?enabled=${enabled}`}`);
  return res?.data ?? [];
}

/** PATCH /da-services/knowledge-base/categories/{category_id}: change a KB Category, e.g. `{ enabled: 0 }` to hide its tab. */
export async function updateKbCategory(categoryId: string, patch: Partial<KbCategoryInput>): Promise<KbCategory | undefined> {
  const res = await authRequest<{ data?: KbCategory }>(`${BASE}/categories/${encodeURIComponent(categoryId)}`, { method: "PATCH", body: patch });
  resetKbCategories();
  return res?.data;
}

/** POST /da-services/knowledge-base/categories (201): a new KB Category; the response carries its category_id. */
export async function createKbCategory(input: KbCategoryInput): Promise<KbCategory> {
  const res = await authRequest<{ data: KbCategory }>(`${BASE}/categories`, { method: "POST", body: input });
  resetKbCategories();
  return res.data;
}

let categoriesCache: Promise<KbCategory[]> | null = null;
/** Every KB Category (enabled or not), read once per page; empty when the call fails (no hardcoded list). */
function allKbCategories(): Promise<KbCategory[]> {
  if (!categoriesCache) {
    categoriesCache = listKbCategoryRows().catch(() => {
      categoriesCache = null;
      return [];
    });
  }
  return categoriesCache;
}

/** Drops the cached categories, so the tabs, dropdowns and labels read them again. */
export function resetKbCategories() {
  categoriesCache = null;
}

const toOption = (c: KbCategory): KbCategoryOption => ({ id: c.category_id, label: c.category_name || c.category_id });

/** The enabled categories, in the backend's order: the Knowledge Base tabs and the article / video form's dropdown. */
export async function listKbCategories(): Promise<KbCategoryOption[]> {
  return (await allKbCategories()).filter(isKbCategoryEnabled).map(toOption);
}

/**
 * The category_ids switched off by the Admin. The article and video lists do not leave their items out, so a reader's
 * list drops them with this (DA-558); it is empty when the categories cannot be read.
 */
export async function disabledKbCategoryIds(): Promise<Set<string>> {
  return new Set((await allKbCategories()).filter((c) => !isKbCategoryEnabled(c)).map((c) => c.category_id));
}

/** category_id → label for every category, disabled ones too (an item may sit in a category hidden since). */
export async function kbCategoryLabels(): Promise<Record<string, string>> {
  return Object.fromEntries((await allKbCategories()).map((c) => [c.category_id, c.category_name || c.category_id]));
}

export interface KbRegion {
  code: string;
  name: string;
}

export type KbGeoLevel = "region" | "zone" | "woreda" | "kebele";
export interface KbGeo extends KbRegion {
  /** Code of the area one level up (zone for a woreda, …). */
  parent: string;
}

/**
 * Areas of one level under `parent` (regions under "ET", zones under a region, woredas under a zone, kebeles under a
 * woreda), from GET /da-services/get_master_data?data_type=geo&field_name=<level>&parent=<code>. Rows {code, name,
 * parent}; the code (e.g. "ET010108") is what audience_scopes takes. Read once per page; a failed read is tried again.
 */
export async function listKbGeo(level: KbGeoLevel, parent: string): Promise<KbGeo[]> {
  const rows = await getMasterData<{ code: string; name: string; parent: string }>({ data_type: "geo", field_name: level, parent, current_page: 1, page_size: 500 });
  return rows.map((r) => ({ code: r.code, name: r.name || r.code, parent: r.parent ?? parent })).sort((a, b) => a.name.localeCompare(b.name));
}

export const listKbRegions = (): Promise<KbRegion[]> => listKbGeo("region", "ET");

/** The 11-character video id of a YouTube watch / youtu.be / shorts / embed URL, or null. */
export function youtubeId(url: string): string | null {
  const m = url.trim().match(/^(?:https?:\/\/)?(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
}

export const youtubeThumbnail = (video: Pick<KbVideo, "thumbnail" | "youtube_id" | "youtube_url">) =>
  video.thumbnail || (() => {
    const id = video.youtube_id || youtubeId(video.youtube_url);
    return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : null;
  })();

/** Plain paragraphs typed in the form → the HTML body the API stores. */
export function textToHtml(text: string): string {
  const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${escape(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

/** "2026-11-10" → "10 Nov 2026"; anything else is shown as it came. */
export function kbDate(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(`${value.slice(0, 10)}T00:00:00`);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

/** "2026-12-16 12:52:38.720401" as "16 Dec 2026, 12:52"; "—" when there is none, the value as sent when it is no date. */
export function kbDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value.replace(" ", "T"));
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** The shape SendToFarmersModal takes; the article's summary is the SMS snippet. */
export function kbArticleToSendable(article: KbArticle, version?: KbArticleLanguage): Article {
  const summary = version?.summary || article.summary || "";
  return {
    id: article.name,
    title: version?.title || article.title,
    category: article.category as Article["category"],
    summary,
    body: [],
    snippet: summary,
    languages: article.languages.some((l) => l.language === KB_LANGUAGES.am) ? ["en", "am"] : ["en"],
    updatedAt: kbDate(article.published_on),
    author: article.source || "",
    sends: article.send_count ?? 0,
  };
}
