"use client";

import { useCallback, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { documentKind, PDF_TYPE, type DocumentKind } from "@/lib/documentKind";

interface ViewedDocument {
  name: string;
  url: string;
  kind: DocumentKind;
  /** An object URL made here from the file's bytes: freed when the viewer closes. */
  owned: boolean;
}

const actionLink = "inline-flex h-10 shrink-0 items-center whitespace-nowrap rounded-md border border-brand-green bg-white px-4 text-sm font-semibold text-brand-green hover:bg-brand-wash";

/**
 * A document shown on the page, in a dialog, instead of in a new browser tab: an image whole (scaled down to fit, never
 * cropped), a PDF in the browser's viewer, an audio file with its player. A file the browser cannot show is offered as
 * a download.
 */
function DocumentViewerModal({ doc, onClose }: { doc: ViewedDocument | null; onClose: () => void }) {
  if (!doc) return null;
  const { name, url, kind, owned } = doc;
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={name}
      size="xl"
      className="max-w-[960px]"
      bodyClassName="bg-surface p-3 sm:p-4"
      footer={
        <>
          {owned ? (
            <a href={url} download={name} className={actionLink}>Download</a>
          ) : (
            // A link to another site ignores `download` and would replace this page, so it opens beside it.
            <a href={url} target="_blank" rel="noopener noreferrer" className={actionLink}>Download</a>
          )}
          <Button type="button" variant="outline" onClick={onClose}>Close</Button>
        </>
      }
    >
      {kind === "image" ? (
        // eslint-disable-next-line @next/next/no-img-element -- an object URL or a signed link, not an optimisable asset
        <img src={url} alt={name} className="mx-auto block h-auto max-h-[calc(100dvh-15rem)] w-auto max-w-full rounded-lg object-contain" />
      ) : kind === "pdf" ? (
        <iframe src={url} title={name} className="block h-[calc(100dvh-15rem)] w-full rounded-lg border border-line bg-white" />
      ) : kind === "audio" ? (
        <audio src={url} controls className="mx-auto block w-full max-w-[480px]" />
      ) : (
        <p className="px-4 py-10 text-center text-[13.5px] text-muted">This file cannot be shown here. Use Download to open it on your device.</p>
      )}
    </Modal>
  );
}

/**
 * The viewer for a screen that lists documents: `showFile` for bytes read from the API or picked on this device,
 * `showLink` for a link the API hands out (a signed URL); render `viewer` once in the screen.
 */
export function useDocumentViewer(): { showFile: (file: Blob, name: string) => void; showLink: (url: string, name: string, type?: string) => void; viewer: ReactNode } {
  const [doc, setDoc] = useState<ViewedDocument | null>(null);

  const show = useCallback((next: ViewedDocument) => {
    setDoc((prev) => {
      if (prev?.owned) URL.revokeObjectURL(prev.url);
      return next;
    });
  }, []);

  const showFile = useCallback(
    (file: Blob, name: string) => {
      const kind = documentKind(name, file.type);
      // A PDF sent without its media type would be saved by the browser instead of shown.
      const typed = kind === "pdf" && file.type !== PDF_TYPE ? new Blob([file], { type: PDF_TYPE }) : file;
      show({ name, url: URL.createObjectURL(typed), kind, owned: true });
    },
    [show],
  );

  // `type`: the file's media type when the caller knows it (a photo is "image/*"), for a link and a name that carry no
  // extension to tell it by.
  const showLink = useCallback(
    (url: string, name: string, type = "") => show({ name, url, kind: documentKind(name, type) === "other" ? documentKind(url) : documentKind(name, type), owned: false }),
    [show],
  );

  const close = useCallback(() => {
    setDoc((prev) => {
      if (prev?.owned) URL.revokeObjectURL(prev.url);
      return null;
    });
  }, []);

  return { showFile, showLink, viewer: <DocumentViewerModal doc={doc} onClose={close} /> };
}
