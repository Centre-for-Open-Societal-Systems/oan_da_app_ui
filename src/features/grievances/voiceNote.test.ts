import { describe, expect, it } from "vitest";
import { downmix, encodeMp3, floatTo16, voiceClock } from "./voiceNote";

describe("voice note", () => {
  it("turns float samples into clipped 16-bit PCM", () => {
    expect(Array.from(floatTo16(new Float32Array([0, 1, -1, 2, -2, 0.5])))).toEqual([0, 32767, -32768, 32767, -32768, 16383]);
  });

  it("averages channels into one", () => {
    expect(Array.from(downmix([new Float32Array([1, 0]), new Float32Array([0, 1])]))).toEqual([0.5, 0.5]);
  });

  it("encodes PCM as MP3 frames", async () => {
    const rate = 44100;
    const pcm = floatTo16(Float32Array.from({ length: rate }, (_, i) => Math.sin((2 * Math.PI * 440 * i) / rate) * 0.5));
    const mp3 = await encodeMp3(pcm, rate);
    expect(mp3.type).toBe("audio/mpeg");
    const bytes = new Uint8Array(await mp3.arrayBuffer());
    expect(bytes.length).toBeGreaterThan(1000);
    // An MPEG audio frame header starts with 11 set bits.
    expect(bytes[0]).toBe(0xff);
    expect(bytes[1] & 0xe0).toBe(0xe0);
  });

  it("shows the clock as m:ss", () => {
    expect(voiceClock(0)).toBe("0:00");
    expect(voiceClock(65)).toBe("1:05");
    expect(voiceClock(180)).toBe("3:00");
  });
});
