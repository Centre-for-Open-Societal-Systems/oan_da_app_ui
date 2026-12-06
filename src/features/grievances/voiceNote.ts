// Voice notes for the raise form, as on the Grievance Service's own form: recorded in the browser, then turned into an
// MP3 (the only audio type the Grievance Service accepts; browsers record WebM or MP4) and sent with the grievance.

/** Longest recording, in seconds; recording stops by itself at this point. */
export const MAX_VOICE_SECONDS = 180;
/** MP3 bit rate: speech, one channel. */
const MP3_KBPS = 64;
/** Samples per MP3 frame (MPEG-1 Layer III). */
const FRAME = 1152;

/** `seconds` as m:ss. */
export const voiceClock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/** Float samples (-1…1) as 16-bit PCM, clipped. */
export function floatTo16(samples: Float32Array): Int16Array {
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}

/** The channels averaged into one. */
export function downmix(channels: readonly Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0];
  const out = new Float32Array(channels[0].length);
  for (const ch of channels) for (let i = 0; i < out.length; i++) out[i] += ch[i] / channels.length;
  return out;
}

/** Mono 16-bit PCM encoded as MP3. The encoder is loaded only when a voice note is made. */
export async function encodeMp3(pcm: Int16Array, sampleRate: number): Promise<Blob> {
  const { Mp3Encoder } = await import("@breezystack/lamejs");
  const encoder = new Mp3Encoder(1, sampleRate, MP3_KBPS);
  const parts: Uint8Array[] = [];
  for (let i = 0; i < pcm.length; i += FRAME) {
    const chunk = encoder.encodeBuffer(pcm.subarray(i, i + FRAME));
    if (chunk.length) parts.push(chunk.slice());
    // Give the page a moment now and then so it stays responsive on a long recording.
    if (i % (FRAME * 400) === 0) await new Promise((r) => setTimeout(r, 0));
  }
  const tail = encoder.flush();
  if (tail.length) parts.push(tail.slice());
  return new Blob(parts as BlobPart[], { type: "audio/mpeg" });
}

/** A browser recording (WebM, MP4 …) as an MP3 file to send with the grievance. */
export async function recordingToMp3(recording: Blob, now = new Date()): Promise<File> {
  const context = new AudioContext();
  try {
    const audio = await context.decodeAudioData(await recording.arrayBuffer());
    const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
    const mp3 = await encodeMp3(floatTo16(downmix(channels)), audio.sampleRate);
    const stamp = now.toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-");
    return new File([mp3], `voice-note-${stamp}.mp3`, { type: "audio/mpeg" });
  } finally {
    void context.close();
  }
}
