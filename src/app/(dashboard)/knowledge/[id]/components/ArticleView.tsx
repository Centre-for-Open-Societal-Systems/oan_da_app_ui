"use client";

import { useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/Card";
import { Pill } from "@/components/ui/Pill";
import { BackLink } from "@/components/ui/BackLink";
import { PageLoader } from "@/components/ui/PageLoader";
import { EmptyState } from "@/components/ui/EmptyState";
import { useAuthStore } from "@/store/useAuthStore";
import { ApiError } from "@/lib/api";
import { KB_LANGUAGES, KB_STATUS_TONE, canArchiveKbItem, canWriteKnowledge, getKbArticle, kbArchiveRights, kbArticleToSendable, kbDate, kbDateTime, sanitizeHtml, smsCounter, useKbCategoryLabels, type KbArchiveRights, type KbArticle } from "@/features/communication";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/Button";
import { Banner } from "@/components/ui/Banner";
import { SendToFarmersButton } from "./SendToFarmersButton";
import { CreateKnowledgeModal } from "../../components/CreateKnowledgeModal";
import { ArchiveKnowledgeModal } from "../../components/ArchiveKnowledgeModal";
import { CategoryTag } from "../../components/KnowledgeHub";

// Basic rich-text styles for the API's HTML body.
const PROSE = "text-[14.5px] leading-relaxed text-ink [&_p]:mb-4 [&_p:last-child]:mb-0 [&_ul]:mb-4 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:mb-4 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:mb-1 [&_h1]:mb-2 [&_h1]:text-[18px] [&_h1]:font-semibold [&_h2]:mb-2 [&_h2]:text-[17px] [&_h2]:font-semibold [&_h3]:mb-2 [&_h3]:font-semibold [&_a]:text-brand-green [&_a]:underline [&_blockquote]:border-l-4 [&_blockquote]:border-line [&_blockquote]:pl-3 [&_blockquote]:text-ink-soft";

// Appendix C.5 Article detail (GET /knowledge-base/articles/{id}): English / Amharic versions, Send to farmers → Broadcast (FR-11).
export function ArticleView({ id }: { id: string }) {
  const role = useAuthStore((s) => s.role);
  // The article holds its category_id; shown by the category's label.
  const categoryLabel = useKbCategoryLabels();
  const [state, setState] = useState<{ id: string; article?: KbArticle; error?: string; notFound?: boolean } | null>(null);
  const [lang, setLang] = useState<string>(KB_LANGUAGES.en);
  const [editOpen, setEditOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const canWrite = canWriteKnowledge(role);

  useEffect(() => {
    let live = true;
    getKbArticle(id).then(
      (article) => live && setState({ id, article }),
      (err) => live && setState({ id, notFound: err instanceof ApiError && err.status === 404, error: err instanceof Error ? err.message : "Could not load the article." }),
    );
    return () => {
      live = false;
    };
  }, [id, reload]);

  const article = state?.id === id ? state.article : undefined;
  // Whether the caller may archive a Published article is said only on the Published list (backend PR #206): it is
  // read for the article's category. A Draft or Archived article is shown only to those who may archive or restore it.
  const rightsKey = canWrite && article?.status === "Published" ? `${article.name}|${reload}` : null;
  const articleCategory = article?.category;
  const [rights, setRights] = useState<{ key: string; rights: KbArchiveRights } | null>(null);
  useEffect(() => {
    if (!rightsKey) return;
    let live = true;
    kbArchiveRights("article", articleCategory).then(
      (found) => live && setRights({ key: rightsKey, rights: found }),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [rightsKey, articleCategory]);
  const version = article?.languages.find((l) => l.language === lang) ?? article?.languages.find((l) => l.language === KB_LANGUAGES.en) ?? article?.languages[0];
  const rawBody = version?.body ?? "";
  const body = useMemo(() => (rawBody ? sanitizeHtml(rawBody) : ""), [rawBody]);

  if (!state || state.id !== id) return <PageLoader label="Loading article…" />;
  if (!article) {
    return (
      <div className="flex w-full flex-col gap-4">
        <BackLink href="/knowledge" label="Back to Knowledge Base" />
        <Card className="shadow-card">
          <EmptyState tone={state.notFound ? "muted" : "error"} title={state.notFound ? "Article not found" : "Could not load the article"} hint={state.notFound ? "It may have been archived or is not published for your area." : state.error} />
        </Card>
      </div>
    );
  }

  const sendable = kbArticleToSendable(article, version);
  const snippet = sendable.snippet;
  const hasAmharic = article.languages.some((l) => l.language === KB_LANGUAGES.am);

  return (
    <div className="flex w-full flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <BackLink href="/knowledge" label="Back to Knowledge Base" />
        {canWrite && (
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="md" className="gap-2" onClick={() => setEditOpen(true)}>
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4 12.5-12.5z" /></svg>
              Edit
            </Button>
            {canArchiveKbItem(article, rights?.key === rightsKey ? rights.rights : null) && (
              <Button type="button" variant={article.status === "Archived" ? "brandOutline" : "dangerOutline"} size="md" className="gap-2" onClick={() => setArchiveOpen(true)}>
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 8v13H3V8M1 3h22v5H1zM10 12h4" /></svg>
                {article.status === "Archived" ? "Restore" : "Archive"}
              </Button>
            )}
          </div>
        )}
      </div>
      {notice && <Banner tone="success" onDismiss={() => setNotice(null)}>{notice}</Banner>}

      {/* minmax(0, 1fr) and min-w-0 let the article column shrink to the window; overflow-wrap breaks long text with no
          spaces inside the card instead of running off the page (DA-555). */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card className="min-w-0 p-0 shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-line px-4 py-3 sm:px-5 sm:py-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <CategoryTag label={categoryLabel(article.category)} />
              {canWriteKnowledge(role) && article.status !== "Published" && <Pill tone={KB_STATUS_TONE[article.status]}>{article.status}</Pill>}
              <span className="text-[12.5px] text-muted">{article.source ? `${article.source} · ` : ""}published {kbDate(article.published_on)}</span>
            </div>
            {hasAmharic && (
              <div role="tablist" aria-label="Language" className="flex rounded-lg bg-surface p-0.5 text-[12.5px]">
                {[KB_LANGUAGES.en, KB_LANGUAGES.am].map((l) => (
                  <button key={l} type="button" role="tab" aria-selected={version?.language === l} onClick={() => setLang(l)}
                    className={cn("rounded-md px-3 py-1 font-medium", version?.language === l ? "bg-white text-brand-green shadow-sm" : "text-ink-soft hover:text-ink")}>
                    {l === KB_LANGUAGES.en ? "English" : "አማርኛ"}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="min-w-0 p-4 sm:p-5 [overflow-wrap:anywhere]">
            <h1 className="text-[20px] font-semibold leading-tight tracking-tight text-ink sm:text-[24px]">{version?.title || article.title}</h1>
            {(version?.summary || article.summary) && <p className="mt-2 text-[14px] leading-relaxed text-ink-soft sm:text-[15px]">{version?.summary || article.summary}</p>}
            {body ? <div className={cn("mt-5", PROSE)} dangerouslySetInnerHTML={{ __html: body }} /> : <p className="mt-5 text-[14px] text-muted">No body text in this language.</p>}
          </div>
        </Card>

        <div className="flex min-w-0 flex-col gap-4">
          <Card className="p-0 shadow-card">
            <h2 className="border-b border-line px-4 py-3 sm:px-5 sm:py-3.5 text-[15px] font-semibold text-ink">SMS-ready snippet</h2>
            <div className="p-4 sm:p-5">
              <p className="rounded-lg border border-line bg-surface p-3 text-[13px] leading-relaxed text-ink [overflow-wrap:anywhere]">{snippet || "—"}</p>
              <p className="mt-1.5 text-[12px] text-muted">{smsCounter(snippet)}</p>
              {snippet && article.status === "Published" && <SendToFarmersButton article={sendable} />}
              <p className="mt-2 text-center text-[12px] text-muted">Dispatched via the Broadcast engine and logged.</p>
            </div>
          </Card>
          <Card className="p-0 shadow-card">
            <h2 className="border-b border-line px-4 py-3 sm:px-5 sm:py-3.5 text-[15px] font-semibold text-ink">Dissemination</h2>
            <div className="p-4 sm:p-5">
              <dl className="grid grid-cols-2 gap-2 text-[13px]">
                <dt className="text-muted" title="Times this article was sent to farmers by SMS">SMS sent</dt><dd className="text-right font-medium text-ink">{article.send_count ?? 0}</dd>
                <dt className="text-muted">Languages</dt><dd className="text-right font-medium text-ink">{hasAmharic ? "English · Amharic" : "English"}</dd>
                <dt className="text-muted">Audience</dt><dd className="text-right font-medium text-ink">{article.audience_scopes?.length ? article.audience_scopes.map((s) => s.woreda || s.zone || s.region).filter(Boolean).join(", ") : "All regions"}</dd>
              </dl>
            </div>
          </Card>
          {/* When the article was created and last changed, and by whom (backend PR #206); "—" for what is not sent. */}
          <Card className="p-0 shadow-card">
            <h2 className="border-b border-line px-4 py-3 sm:px-5 sm:py-3.5 text-[15px] font-semibold text-ink">Record details</h2>
            <div className="p-4 sm:p-5">
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[13px]">
                <dt className="text-muted">Created on</dt><dd className="text-right font-medium text-ink">{kbDateTime(article.creation)}</dd>
                <dt className="text-muted">Created by</dt><dd className="text-right font-medium text-ink [overflow-wrap:anywhere]">{article.owner_full_name || "—"}</dd>
                <dt className="text-muted">Modified on</dt><dd className="text-right font-medium text-ink">{kbDateTime(article.modified)}</dd>
                <dt className="text-muted">Modified by</dt><dd className="text-right font-medium text-ink [overflow-wrap:anywhere]">{article.modified_by_full_name || "—"}</dd>
              </dl>
            </div>
          </Card>
        </div>
      </div>

      {canWrite && editOpen && (
        <CreateKnowledgeModal
          key={article.modified ?? article.name}
          isOpen
          editing={{ kind: "article", article }}
          onClose={() => setEditOpen(false)}
          onSaved={(_kind, title) => {
            setEditOpen(false);
            setNotice(`Article “${title}” updated.`);
            setReload((n) => n + 1);
          }}
        />
      )}
      {canWrite && archiveOpen && (
        <ArchiveKnowledgeModal
          kind="article"
          name={article.name}
          title={article.title}
          restore={article.status === "Archived"}
          onClose={() => setArchiveOpen(false)}
          onDone={(s) => {
            setArchiveOpen(false);
            setNotice(s === "Archived" ? "Article archived. Development Agents no longer see it." : "Article restored and published again.");
            setReload((n) => n + 1);
          }}
        />
      )}
    </div>
  );
}
