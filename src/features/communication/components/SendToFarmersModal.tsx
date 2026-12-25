"use client";

import { useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Banner } from "@/components/ui/Banner";
import { ErrorAlert } from "@/components/ui/ErrorAlert";
import { FormField } from "@/components/ui/FormField";
import { Textarea } from "@/components/ui/Textarea";
import { Select } from "@/components/ui/Select";
import { Checkbox } from "@/components/ui/Checkbox";
import { SmsPreview } from "./SmsPreview";
import { isUnicodeSms, smsCounter, smsSegments } from "../sms";
import { type Article } from "../data";
import { KB_LANGUAGES, sendKbArticleToFarmers, type KbSendChannel, type KbSendRequest } from "../knowledgeApi";
import { AreaPicker, type AreaSelection } from "@/features/geo";

// FR-11 "Send to farmers": the message, the area and the channels go to POST /knowledge-base/articles/{id}/send-to-farmers,
// which records the send; a background job reaches the farmers of the area by SMS, Telegram or both.

/** One SMS part, as the backend requires: 160 characters, or 70 with Amharic (Unicode) text. */
const oneSmsLimit = (text: string) => (isUnicodeSms(text) ? 70 : 160);

/** Telegram's limit on one message, in UTF-16 code units (as `String.length` counts). */
const TELEGRAM_LIMIT = 4096;

const LANGUAGE_LABEL: Record<Article["languages"][number], string> = { en: "English", am: "Amharic (አማርኛ)" };

const CHANNELS: { value: KbSendChannel; label: string }[] = [
  { value: "sms", label: "SMS" },
  { value: "telegram", label: "Telegram" },
];

const message = (err: unknown) => (err instanceof Error ? err.message : "Could not send. Try again.");

export function SendToFarmersModal({ article, isOpen, onClose }: { article: Article; isOpen: boolean; onClose: () => void }) {
  const [text, setText] = useState(article.snippet);
  // The area from the geo Master Data: the user's own (from /me) is fixed, other levels are picked. Codes are sent.
  const [area, setArea] = useState<AreaSelection | null>(null);
  const woredaName = area?.woreda?.name ?? "";
  const languages = article.languages.length ? article.languages : (["en"] as Article["languages"]);
  const [language, setLanguage] = useState<Article["languages"][number]>(languages[0]);
  const [channels, setChannels] = useState<Set<KbSendChannel>>(new Set(["sms"]));
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<KbSendRequest | null>(null);
  // Errors show under each field once Send has been pressed (DA-549), instead of a Send button that only stays grey.
  const [touched, setTouched] = useState(false);

  // With SMS picked the one message must fit one SMS part; a Telegram-only send takes Telegram's limit.
  const telegramOnly = channels.has("telegram") && !channels.has("sms");
  const limit = oneSmsLimit(text);
  const counter = telegramOnly ? `${text.trim().length} / ${TELEGRAM_LIMIT} characters` : smsCounter(text, limit);
  const messageLength = [...text.trim()].length;
  const errors = {
    message:
      messageLength === 0
        ? "Enter the message."
        : messageLength < 5
          ? "Enter a message of at least 5 characters."
          : telegramOnly
            ? text.trim().length > TELEGRAM_LIMIT
              ? `Shorten the message to ${TELEGRAM_LIMIT} characters.`
              : undefined
            : smsSegments(text.trim()) > 1
              ? "Shorten the message to one SMS: 160 characters, or 70 with Amharic text."
              : undefined,
    woreda: area?.woreda?.code ? undefined : "Pick the Region, Zone and Woreda to send to.",
    channels: channels.size > 0 ? undefined : "Pick at least one channel.",
  };
  const valid = !errors.message && !errors.woreda && !errors.channels;
  const show = (key: keyof typeof errors) => (touched ? errors[key] : undefined);

  const send = async () => {
    setTouched(true);
    if (!valid || sending) return;
    setSending(true);
    setError(null);
    try {
      const result = await sendKbArticleToFarmers(article.id, {
        message: text,
        language: KB_LANGUAGES[language],
        channels: CHANNELS.map((c) => c.value).filter((c) => channels.has(c)),
        region: area?.region?.code,
        zone: area?.zone?.code,
        woreda: area?.woreda?.code,
      });
      setSent(result);
    } catch (err) {
      // ApiError.message carries the backend's reason (message too long, area outside the sender's, …).
      setError(message(err));
    } finally {
      setSending(false);
    }
  };

  const toggle = (c: KbSendChannel) =>
    setChannels((prev) => {
      const next = new Set(prev);
      if (next.has(c)) next.delete(c);
      else next.add(c);
      return next;
    });

  const close = () => {
    setSent(null);
    setTouched(false);
    setError(null);
    onClose();
  };

  return (
    <Modal isOpen={isOpen} onClose={close} title="Send to Farmers" subtitle={article.title} size="xl"
      footer={sent ? <Button variant="brand" onClick={close}>Done</Button> : (
        <>
          <Button variant="outline" onClick={close} disabled={sending}>Cancel</Button>
          <Button variant="brand" onClick={() => void send()} disabled={sending}>{sending ? "Sending…" : "Send to the recipients"}</Button>
        </>
      )}
    >
      {sent ? (
        <Banner tone="success" title="Send to farmers queued">
          Request {sent.sendRequestId} is {sent.deliveryStatus.toLowerCase()}. Farmers in {woredaName} Woreda will receive it by{" "}
          {CHANNELS.filter((c) => channels.has(c.value)).map((c) => c.label).join(" and ")}.
          {channels.has("telegram") ? " Telegram reaches only farmers who have linked their phone number to the bot." : ""}
        </Banner>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-[1fr_260px]">
          <div className="flex flex-col gap-4">
            {error && <ErrorAlert message={error} />}
            <FormField label="Message" htmlFor="snippet" required
              hint={show("message") ? `${show("message")} · ${counter}` : counter}
              hintTone={show("message") ? "error" : "muted"}>
              <Textarea id="snippet" rows={5} value={text} onChange={(e) => setText(e.target.value)} />
            </FormField>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <AreaPicker depth="woreda" required hideLocked idPrefix="audience" onChange={setArea} error={show("woreda")} />
                {woredaName && <p className="mt-1 text-[12.5px] text-muted">All farmers in {woredaName} Woreda</p>}
              </div>
              <FormField label="Language" htmlFor="lang">
                <Select id="lang" value={language} onChange={(e) => setLanguage(e.target.value as Article["languages"][number])}>
                  {languages.map((l) => <option key={l} value={l}>{LANGUAGE_LABEL[l]}</option>)}
                </Select>
              </FormField>
            </div>
            <fieldset>
              <legend className="text-[14px] font-medium text-ink">Channels<span className="ml-1 text-danger">*</span></legend>
              <div className="mt-2 flex gap-5">
                {CHANNELS.map((c) => (
                  <label key={c.value} className="flex cursor-pointer items-center gap-2 text-[13.5px] text-slate-700">
                    <Checkbox checked={channels.has(c.value)} onChange={() => toggle(c.value)} /> {c.label}
                  </label>
                ))}
              </div>
              {show("channels") && <p className="mt-1.5 text-[12.5px] text-danger">{show("channels")}</p>}
              <p className="mt-1.5 text-[12px] text-muted">Telegram reaches only farmers who have linked their phone number to the bot.</p>
            </fieldset>
          </div>
          <SmsPreview text={text} sender="OpenAgriNet" />
        </div>
      )}
    </Modal>
  );
}
