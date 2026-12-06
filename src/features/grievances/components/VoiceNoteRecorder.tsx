"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/Spinner";
import { MAX_VOICE_SECONDS, recordingToMp3, voiceClock } from "../voiceNote";
import { MAX_EVIDENCE_FILES } from "../evidence";

type Phase = "idle" | "starting" | "recording" | "processing";

interface VoiceNoteRecorderProps {
  /** The recorded voice note (MP3), or null. */
  value: File | null;
  onChange: (file: File | null) => void;
  disabled?: boolean;
  /** No room for another file on the grievance. */
  full?: boolean;
}

const startError = (err: unknown) => {
  const name = err instanceof DOMException ? err.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "Microphone access was blocked. Allow it in your browser settings and try again.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No microphone was found. Connect one and try again.";
  return "We could not start the recording. Please try again.";
};

/**
 * "Record voice note", as on the Grievance Service's form: record (up to 3 minutes), stop, play back, record again or
 * remove. The recording is turned into an MP3 and sent with the grievance as one of its files.
 */
export function VoiceNoteRecorder({ value, onChange, disabled, full }: VoiceNoteRecorderProps) {
  const recorderRef = useRef<MediaRecorder | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const supported = typeof window !== "undefined" && typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia;

  // A playable link for the voice note, released when it changes or the form closes.
  const url = useMemo(() => (value ? URL.createObjectURL(value) : null), [value]);
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);

  // Ticks while recording.
  useEffect(() => {
    if (phase !== "recording") return;
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [phase]);

  // Stops at the limit.
  useEffect(() => {
    if (phase === "recording" && seconds >= MAX_VOICE_SECONDS) recorderRef.current?.stop();
  }, [phase, seconds]);

  // Stops the microphone if the form closes mid-recording.
  useEffect(() => () => {
    const r = recorderRef.current;
    if (r && r.state !== "inactive") {
      r.onstop = null;
      r.stop();
      r.stream.getTracks().forEach((t) => t.stop());
    }
  }, []);

  const start = async () => {
    setError(null);
    setPhase("starting");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      setError(startError(err));
      setPhase("idle");
      return;
    }
    const chunks: Blob[] = [];
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream);
    } catch (err) {
      // The microphone is already open: switch it off before giving up.
      stream.getTracks().forEach((t) => t.stop());
      setError(startError(err));
      setPhase("idle");
      return;
    }
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      recorderRef.current = null;
      setPhase("processing");
      try {
        onChange(await recordingToMp3(new Blob(chunks, { type: recorder.mimeType })));
      } catch {
        setError("We could not process the recording. Please try again.");
      } finally {
        setPhase("idle");
      }
    };
    try {
      recorder.start(1000);
    } catch (err) {
      stream.getTracks().forEach((t) => t.stop());
      setError(startError(err));
      setPhase("idle");
      return;
    }
    recorderRef.current = recorder;
    setSeconds(0);
    setPhase("recording");
  };

  const stop = () => recorderRef.current?.stop();

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-line bg-surface/60 p-3.5">
      <div>
        <p className="text-[14px] font-medium text-ink">Voice recording</p>
        <p className="text-[12.5px] text-muted">Speak in your own words instead of typing. Officers will listen to the recording and route it to the right department.</p>
      </div>

      {!supported ? (
        <p className="text-[12.5px] text-muted">Voice recording is not supported in this browser.</p>
      ) : phase === "recording" ? (
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex items-center gap-2 text-[13.5px] font-semibold text-danger" role="status">
            <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-danger" aria-hidden="true" />
            Recording {voiceClock(seconds)} / {voiceClock(MAX_VOICE_SECONDS)}
          </span>
          <Button variant="outline" onClick={stop}>Stop recording</Button>
        </div>
      ) : phase === "starting" || phase === "processing" ? (
        <p className="flex items-center gap-2 text-[13px] text-muted" role="status">
          <Spinner className="h-4 w-4" />
          {phase === "starting" ? "Starting the microphone…" : "Preparing recording…"}
        </p>
      ) : value && url ? (
        <div className="flex flex-col gap-2">
          <audio controls src={url} className="w-full" aria-label="Your voice recording" />
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => void start()} disabled={disabled}>Record again</Button>
            <Button variant="outline" onClick={() => onChange(null)} disabled={disabled} className="text-danger">Remove voice recording</Button>
          </div>
        </div>
      ) : (
        <div>
          <Button variant="outline" onClick={() => void start()} disabled={disabled || full} className="gap-2">
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10a7 7 0 0014 0M12 17v5" />
            </svg>
            Record voice note
          </Button>
          {full && <p className="mt-1.5 text-[12.5px] text-danger">You can attach up to {MAX_EVIDENCE_FILES} files per grievance. Remove one before recording.</p>}
        </div>
      )}

      {error && <p role="alert" className="text-[12.5px] font-medium text-danger">{error}</p>}
    </div>
  );
}
