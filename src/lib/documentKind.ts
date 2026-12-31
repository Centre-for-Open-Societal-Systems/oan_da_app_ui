/** How the document viewer shows a file: on the page (image, PDF, audio) or as a download only. */
export type DocumentKind = "image" | "pdf" | "audio" | "other";

const BY_EXTENSION: Record<string, DocumentKind> = {
  jpg: "image", jpeg: "image", png: "image", webp: "image", gif: "image", bmp: "image", svg: "image",
  pdf: "pdf",
  mp3: "audio", m4a: "audio", wav: "audio", ogg: "audio", webm: "audio",
};

/** The media type to give a PDF whose server sent none of its own, so the browser shows it instead of saving it. */
export const PDF_TYPE = "application/pdf";

/**
 * The kind of a file from its media type, else from the extension of its name (or of a link's path, query left out).
 * A server may send "application/octet-stream" for any file, so the name decides when the type does not.
 */
export function documentKind(name: string, type = ""): DocumentKind {
  const media = type.toLowerCase();
  if (media.startsWith("image/")) return "image";
  if (media === PDF_TYPE) return "pdf";
  if (media.startsWith("audio/")) return "audio";
  const extension = /\.([a-z0-9]+)$/i.exec(name.split(/[?#]/)[0])?.[1].toLowerCase() ?? "";
  return BY_EXTENSION[extension] ?? "other";
}
