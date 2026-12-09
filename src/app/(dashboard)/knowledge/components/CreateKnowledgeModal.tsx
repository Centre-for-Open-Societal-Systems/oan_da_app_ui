"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { ErrorAlert } from "@/components/ui/ErrorAlert";
import { Spinner } from "@/components/ui/Spinner";
import {
  KB_LANGUAGES,
  MAX_KB_SHORT_DESCRIPTION,
  createKbArticle,
  createKbVideo,
  htmlToText,
  kbDate,
  listKbCategories,
  smsCounter,
  useKbCategoryLabels,
  textToHtml,
  updateKbArticle,
  updateKbVideo,
  youtubeId,
  type KbArticle,
  type KbArticleLanguage,
  type KbCategoryOption,
  type KbStatus,
  type KbVideo,
} from "@/features/communication";
import { useAuthStore } from "@/store/useAuthStore";
import { AudienceFields, audienceScopes, initialAudience, type AudienceDraft } from "./AudienceFields";

export type KnowledgeKind = "article" | "video";

/** The item being edited; without it the form creates a new one. */
export type KnowledgeEditing = { kind: "article"; article: KbArticle } | { kind: "video"; video: KbVideo };

interface LangDraft {
  title: string;
  summary: string;
  body: string;
}
const emptyLang: LangDraft = { title: "", summary: "", body: "" };
/** Today on the user's own calendar, "2026-12-05" (not UTC, which is still yesterday early in the morning east of it). */
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

function langDraft(v: KbArticleLanguage | undefined): LangDraft {
  return v ? { title: v.title ?? "", summary: v.summary ?? "", body: htmlToText(v.body ?? "") } : emptyLang;
}

/** Body to send: the original HTML when the text was not touched (keeps its formatting), else the new paragraphs. */
function bodyHtml(text: string, original: KbArticleLanguage | undefined): string | undefined {
  if (!text.trim()) return undefined;
  if (original?.body && htmlToText(original.body) === text) return original.body;
  return textToHtml(text);
}

/**
 * Add or edit an article (English + optional Amharic) or a YouTube video. Supervisor / Admin only.
 * Mount it fresh for each item (e.g. with a `key`): its fields start from `editing`.
 */
export function CreateKnowledgeModal({ isOpen, initialKind = "article", editing, onClose, onSaved }: {
  isOpen: boolean;
  initialKind?: KnowledgeKind;
  editing?: KnowledgeEditing;
  onClose: () => void;
  onSaved: (kind: KnowledgeKind, title: string, status: KbStatus, mode: "created" | "updated") => void;
}) {
  const article = editing?.kind === "article" ? editing.article : undefined;
  const video = editing?.kind === "video" ? editing.video : undefined;
  const item = article ?? video;
  const origEn = article?.languages.find((l) => l.language === KB_LANGUAGES.en) ?? (article ? { language: KB_LANGUAGES.en, title: article.title, summary: article.summary } : undefined);
  /** Other language versions of an edited article: sent back unchanged, since `languages` replaces the whole table. */
  const otherLanguages = article?.languages.filter((l) => l.language !== KB_LANGUAGES.en) ?? [];

  // Source is the signed-in user (not editable); an edited item keeps the source it was saved with.
  const userName = useAuthStore((s) => s.user?.name ?? "");
  const source = item?.source || userName;

  const kind: KnowledgeKind = editing?.kind ?? initialKind;
  const [category, setCategory] = useState<string>(item?.category ?? "");
  /** The enabled categories from GET /knowledge-base/categories; null while loading. The item stores the category_id. */
  const [categories, setCategories] = useState<KbCategoryOption[] | null>(null);
  const categoryLabel = useKbCategoryLabels();
  // Published on is not picked here: it is the day the item is published. A draft has none until then (it may be
  // created long before it is published); an item already published keeps its date.
  const savedPublishedOn = item?.published_on?.slice(0, 10) ?? null;
  // A new item, a draft or a published item is saved as a draft or published (the two footer buttons), so an edit
  // can take a published item back to draft; an archived item keeps its status (Restore changes it).
  const canChooseStatus = item?.status !== "Archived";
  const isPublished = item?.status === "Published";
  // The publish date picked for a new item or a draft: today or a later day (never an earlier one). GET /knowledge-base
  // has no scheduling: a published item is visible at once, so a later date is only the date shown on it.
  const pickPublishDate = !item || item.status === "Draft";
  const [publishOn, setPublishOn] = useState(today);
  // Audience by role: Supervisor's own Woreda, Executive's own Region, Admin anything (see AudienceFields).
  const role = useAuthStore((s) => s.role);
  const userScope = useAuthStore((s) => s.profile?.scope);
  const [audience, setAudience] = useState<AudienceDraft>(() => initialAudience(role, userScope, item?.audience_scopes));
  // Article
  const [en, setEn] = useState<LangDraft>(() => langDraft(origEn));
  // Video
  const [videoTitle, setVideoTitle] = useState(video?.title ?? "");
  const [videoUrl, setVideoUrl] = useState(video?.youtube_url ?? "");
  const [description, setDescription] = useState(video?.description ?? "");

  /** The status being saved while a save runs, else null. */
  const [savingAs, setSavingAs] = useState<KbStatus | null>(null);
  const saving = savingAs !== null;
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    let live = true;
    listKbCategories().then((c) => live && setCategories(c));
    return () => {
      live = false;
    };
  }, [isOpen]);

  const ytId = youtubeId(videoUrl);

  // Required: title, short description and summary for an article; title + YouTube URL for a video. A title is at
  // most KB_TITLE_MAX characters, as KB Article, KB Article Language and KB Video store it (the backend refuses longer).
  const errors: Record<string, string> = {};
  const tooLong = (title: string) => (title.trim().length > KB_TITLE_MAX ? `Keep the title to ${KB_TITLE_MAX} characters or fewer.` : undefined);
  if (kind === "article") {
    if (en.title.trim().length < 3) errors.enTitle = "Enter a title of at least 3 characters.";
    const enTitleTooLong = tooLong(en.title);
    if (enTitleTooLong) errors.enTitle = enTitleTooLong;
    if (en.summary.trim().length < 10) errors.enSummary = "Enter a short description of at least 10 characters.";
    else if ([...en.summary.trim()].length > MAX_KB_SHORT_DESCRIPTION) errors.enSummary = `Keep the short description to ${MAX_KB_SHORT_DESCRIPTION} characters or fewer.`;
    if (!en.body.trim()) errors.enBody = "Enter the summary.";
  } else {
    if (videoTitle.trim().length < 3) errors.videoTitle = "Enter a title of at least 3 characters.";
    const videoTitleTooLong = tooLong(videoTitle);
    if (videoTitleTooLong) errors.videoTitle = videoTitleTooLong;
    // Optional, but at most one SMS like an article's short description (DA-554).
    if ([...description.trim()].length > MAX_KB_SHORT_DESCRIPTION) errors.videoDescription = `Keep the short description to ${MAX_KB_SHORT_DESCRIPTION} characters or fewer.`;
    if (!ytId) errors.videoUrl = "Paste a YouTube link, e.g. https://youtu.be/…";
  }
  if (!category) errors.category = "Pick a category.";
  if (pickPublishDate && publishOn && publishOn < today()) errors.publishOn = "Pick today or a later date.";
  const valid = Object.keys(errors).length === 0;
  const show = (key: string) => (touched ? errors[key] : undefined);

  const close = () => {
    if (!saving) onClose();
  };

  const submit = async (status: KbStatus) => {
    setTouched(true);
    if (!valid) return;
    setSavingAs(status);
    setError(null);
    const audience_scopes = audienceScopes(audience);
    // Publishing sets the picked date, today by default (an item already published keeps its own). A draft has none: a published item saved
    // as a draft loses its date, so publishing it again dates it that day. An archived item's date is left as it is.
    const published_on = status === "Published" ? (isPublished && savedPublishedOn) || publishOn || today() : status === "Draft" ? (item?.published_on ? null : undefined) : undefined;
    const common = { category, source: source.trim() || undefined, ...(published_on !== undefined ? { published_on } : {}), status, audience_scopes };
    try {
      if (kind === "article") {
        // The API needs at least one language version; the form writes the English one.
        const languages: KbArticleLanguage[] = [{ language: KB_LANGUAGES.en, title: en.title.trim(), summary: en.summary.trim(), body: bodyHtml(en.body, origEn) }, ...otherLanguages];
        const input = { title: en.title.trim(), summary: en.summary.trim(), languages, ...common };
        if (article) await updateKbArticle(article.name, input);
        else await createKbArticle(input);
        onSaved("article", input.title, status, article ? "updated" : "created");
      } else {
        const input = { title: videoTitle.trim(), description: description.trim() || undefined, youtube_url: videoUrl.trim(), ...common };
        if (video) await updateKbVideo(video.name, input);
        else await createKbVideo(input);
        onSaved("video", input.title, status, video ? "updated" : "created");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save. Please try again.");
    } finally {
      setSavingAs(null);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={close}
      title={editing ? (kind === "video" ? "Edit Video" : "Edit Article") : kind === "video" ? "Add YouTube Video" : "Create Article"}
      subtitle={editing ? item?.title : "Published content is visible to Development Agents in the selected areas"}
      size="xl"
      footer={
        <>
          <Button variant="outline" onClick={close} disabled={saving}>Cancel</Button>
          {canChooseStatus ? (
            <>
              {/* A YouTube video has no draft: it is published or archived (DA-527). */}
              {kind === "article" && (
                <Button variant="outline" onClick={() => submit("Draft")} disabled={saving || (touched && !valid)} className="gap-2">
                  {savingAs === "Draft" && <Spinner className="h-4 w-4" />}
                  Save as draft
                </Button>
              )}
              <Button variant="brand" onClick={() => submit("Published")} disabled={saving || (touched && !valid)} className="gap-2">
                {savingAs === "Published" && <Spinner className="h-4 w-4" />}
                Publish
              </Button>
            </>
          ) : (
            <Button variant="brand" onClick={() => submit(item!.status)} disabled={saving || (touched && !valid)} className="gap-2">
              {saving && <Spinner className="h-4 w-4" />}
              Save changes
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-5">
        {error && <ErrorAlert message={error} />}

        {/* What is being added comes from the tab it was opened from (Articles or YouTube Videos) and is fixed. */}
        {kind === "article" ? (
          <Section title="Content">
            <FormField label="Title" htmlFor="kb-title" required hint={show("enTitle") ?? titleCount(en.title)} hintTone={show("enTitle") ? "error" : "muted"}>
              <Input id="kb-title" value={en.title} maxLength={KB_TITLE_MAX} placeholder="e.g. Teff row-planting: spacing and seed rate" onChange={(e) => setEn({ ...en, title: e.target.value })} />
            </FormField>
            <FormField label="Short Description" htmlFor="kb-short" required
              hint={show("enSummary") || smsCounter(en.summary, MAX_KB_SHORT_DESCRIPTION)}
              hintTone={show("enSummary") ? "error" : "muted"}>
              <Textarea id="kb-short" rows={2} maxLength={MAX_KB_SHORT_DESCRIPTION} value={en.summary} onChange={(e) => setEn({ ...en, summary: e.target.value })} placeholder="One or two sentences a farmer can act on." />
            </FormField>
            <FormField label="Summary" htmlFor="kb-body" required
              hint={show("enBody") || (editing ? "Leave an empty line between paragraphs. Editing the text replaces its original formatting." : "Leave an empty line between paragraphs.")}
              hintTone={show("enBody") ? "error" : "muted"}>
              <Textarea id="kb-body" rows={7} value={en.body} onChange={(e) => setEn({ ...en, body: e.target.value })} placeholder="Full guidance for the Development Agent…" />
            </FormField>
          </Section>
        ) : (
          <Section title="Video">
            <FormField label="YouTube link" htmlFor="kb-url" required hint={show("videoUrl") ?? "youtube.com/watch, youtu.be or shorts links."} hintTone={show("videoUrl") ? "error" : "muted"}>
              <Input id="kb-url" type="url" inputMode="url" value={videoUrl} placeholder="https://youtu.be/…" onChange={(e) => setVideoUrl(e.target.value)} />
            </FormField>
            {ytId && (
              <div className="flex items-center gap-3 rounded-lg border border-line bg-surface p-2">
                {/* eslint-disable-next-line @next/next/no-img-element -- small preview of the pasted link */}
                <img src={`https://i.ytimg.com/vi/${ytId}/mqdefault.jpg`} alt="" className="h-[63px] w-28 shrink-0 rounded-md object-cover" />
                <p className="text-[12.5px] text-ink-soft">Thumbnail is taken from YouTube.<span className="block text-muted">Video id: {ytId}</span></p>
              </div>
            )}
            <FormField label="Title" htmlFor="kb-vtitle" required hint={show("videoTitle") ?? titleCount(videoTitle)} hintTone={show("videoTitle") ? "error" : "muted"}>
              <Input id="kb-vtitle" value={videoTitle} maxLength={KB_TITLE_MAX} onChange={(e) => setVideoTitle(e.target.value)} placeholder="e.g. Profitable poultry farming" />
            </FormField>
            <FormField label="Short Description" htmlFor="kb-desc"
              hint={show("videoDescription") || `What the farmer will learn from the video · ${smsCounter(description, MAX_KB_SHORT_DESCRIPTION)}`}
              hintTone={show("videoDescription") ? "error" : "muted"}>
              <Textarea id="kb-desc" rows={3} maxLength={MAX_KB_SHORT_DESCRIPTION} value={description} onChange={(e) => setDescription(e.target.value)} />
            </FormField>
          </Section>
        )}

        <Section title="Details">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Category" htmlFor="kb-cat" required hint={show("category")} hintTone="error">
              <Select id="kb-cat" value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="" disabled>{categories === null ? "Loading categories…" : "Select category"}</option>
                {/* The value sent is the category_id; an item saved under a category no longer enabled keeps it as an option. */}
                {[...(categories ?? []), ...(category && !(categories ?? []).some((c) => c.id === category) ? [{ id: category, label: categoryLabel(category) }] : [])].map((c) => (
                  <option key={c.id} value={c.id}>{c.label}</option>
                ))}
              </Select>
            </FormField>
            <FormField label="Source" htmlFor="kb-source" hint={editing ? "Saved with the item." : "Your name, from your sign-in."}>
              <Input id="kb-source" value={source} readOnly aria-readonly="true" tabIndex={-1} className="cursor-not-allowed bg-surface text-ink-soft" />
            </FormField>
            {/* Created on: the day the item was first saved (a draft may wait days before it is published). */}
            <FormField label="Created on" htmlFor="kb-created" hint={item ? (item.creation ? "Saved with the item." : "Not sent by the server yet.") : "Set when you save it."}>
              <Input id="kb-created" value={item ? kbDate(item.creation) : kbDate(today())} readOnly aria-readonly="true" tabIndex={-1} className="cursor-not-allowed bg-surface text-ink-soft" />
            </FormField>
            {pickPublishDate ? (
              <FormField label="Published on" htmlFor="kb-date" hint={show("publishOn") ?? "Today or a later date; saved when you publish."} hintTone={show("publishOn") ? "error" : "muted"}>
                <Input id="kb-date" type="date" value={publishOn} min={today()} onChange={(e) => setPublishOn(e.target.value)} />
              </FormField>
            ) : (
              <FormField label="Published on" htmlFor="kb-date" hint={isPublished && savedPublishedOn ? "Kept on Publish; Save as draft clears it." : "Saved with the item."}>
                <Input id="kb-date" value={savedPublishedOn ? kbDate(savedPublishedOn) : "—"} readOnly aria-readonly="true" tabIndex={-1} className="cursor-not-allowed bg-surface text-ink-soft" />
              </FormField>
            )}
          </div>
        </Section>

        <Section title="Audience" hint="Development Agents in the selected areas see this content.">
          <AudienceFields role={role} value={audience} onChange={setAudience} />
        </Section>
      </div>
    </Modal>
  );
}

/** Longest title KB Article, KB Article Language and KB Video accept (their `title` field length). */
const KB_TITLE_MAX = 200;

const titleCount = (title: string) => `${title.length} / ${KB_TITLE_MAX} characters`;

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-line p-4">
      <div>
        <h3 className="text-[14px] font-semibold text-ink">{title}</h3>
        {hint && <p className="mt-0.5 text-[12.5px] text-muted">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

