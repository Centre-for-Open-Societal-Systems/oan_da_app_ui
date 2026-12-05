import { describe, expect, it } from "vitest";
import { grievanceDescription, isVoiceNote, VOICE_NOTE_DESCRIPTION } from "./api";

describe("description with a voice note", () => {
  it("keeps a typed description that meets the minimum", () => {
    expect(grievanceDescription("  Canal blocked near the school for two weeks ", true, 20)).toBe("Canal blocked near the school for two weeks");
    expect(grievanceDescription("Canal blocked near the school for two weeks", false, 20)).toBe("Canal blocked near the school for two weeks");
  });

  it("completes an empty or short one when a voice note is attached", () => {
    expect(grievanceDescription("", true, 20)).toBe(VOICE_NOTE_DESCRIPTION);
    expect(grievanceDescription("Canal blocked", true, 20)).toBe(`Canal blocked. ${VOICE_NOTE_DESCRIPTION}`);
    expect(VOICE_NOTE_DESCRIPTION.length).toBeGreaterThanOrEqual(20);
  });

  it("leaves a short one alone without a voice note (the form blocks it)", () => {
    expect(grievanceDescription("short", false, 20)).toBe("short");
  });

  it("knows a voice note by MP3", () => {
    expect(isVoiceNote(new File(["x"], "note.MP3"))).toBe(true);
    expect(isVoiceNote(new File(["x"], "clip", { type: "audio/mpeg" }))).toBe(true);
    expect(isVoiceNote(new File(["x"], "photo.jpg", { type: "image/jpeg" }))).toBe(false);
  });
});
