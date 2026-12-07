// SMS length rules for messages that may go out as SMS (Broadcast, Send to farmers).

/**
 * Longest Broadcast message. The backend stores the body without a limit (Small Text), so the portal sets one: three
 * SMS segments of plain text (3 × 153 once a message is split), which keeps it readable on a basic phone (DA-532).
 */
export const MAX_BROADCAST_MESSAGE = 459;

/**
 * Longest Knowledge Base short description, of an article (DA-548) and of a video (DA-554): one plain-text SMS, as it is
 * the text sent to farmers. The backend stores both without a limit (Small Text), so the portal sets one.
 */
export const MAX_KB_SHORT_DESCRIPTION = 160;

// The GSM 03.38 basic alphabet (and its extension table): text made only of these goes in 160-character segments.
const GSM_CHARS = "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà^{}\\[~]|€";
const GSM = new Set(GSM_CHARS);

/** Whether the text needs Unicode SMS (e.g. Amharic), which fits 70 characters a segment instead of 160. */
export const isUnicodeSms = (text: string) => [...text].some((c) => !GSM.has(c));

/** How many SMS segments the text takes: 160 / 70 characters in one, 153 / 67 each once it is split. */
export function smsSegments(text: string): number {
  const length = [...text].length;
  if (length === 0) return 1;
  const [single, part] = isUnicodeSms(text) ? [70, 67] : [160, 153];
  return length <= single ? 1 : Math.ceil(length / part);
}

/** "123 / 480 characters · 1 SMS segment" (with "Unicode" for Amharic text), for the field hint. */
export function smsCounter(text: string, max?: number): string {
  const length = [...text].length;
  const segments = smsSegments(text);
  return `${max ? `${length} / ${max}` : length} characters · ${segments} SMS segment${segments > 1 ? "s" : ""}${isUnicodeSms(text) ? " (Unicode)" : ""}`;
}
