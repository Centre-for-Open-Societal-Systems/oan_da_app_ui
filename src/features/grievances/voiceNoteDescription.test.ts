import { describe, expect, it } from "vitest";
import { grievanceClassification, grievanceDescription, isVoiceNote, VOICE_NOTE_DESCRIPTION, type GrievanceOptions } from "./api";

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

describe("category and type with a voice note", () => {
  const options: GrievanceOptions = {
    categories: [
      { value: "Water & Resources", label: "Water & Resources", subcategories: [{ value: "Canal maintenance problems", label: "Canal maintenance problems" }] },
      { value: "099", label: "Other", subcategories: [{ value: "GT-OTHER", label: "Others" }, { value: "GT-1", label: "Late answer" }] },
    ],
    grievanceTypes: [],
    statuses: [],
    submitterTypes: [],
  };

  it("sends Other for both when a voice grievance leaves them empty", () => {
    // The service's own "Other" options when its lists have them.
    expect(grievanceClassification(options, "", "", true)).toEqual({ category: "099", type: "GT-OTHER", typeLabel: "Others" });
    // The plain word when they do not, or the lists did not load.
    expect(grievanceClassification(null, "", "", true)).toEqual({ category: "Other", type: "Other", typeLabel: "Other" });
    // The form's default category is not a choice: with no type picked, both go as Other.
    expect(grievanceClassification(options, "Water & Resources", "", true)).toEqual({ category: "099", type: "GT-OTHER", typeLabel: "Others" });
  });

  it("keeps what was chosen, and fills nothing without a voice note", () => {
    expect(grievanceClassification(options, "Water & Resources", "Canal maintenance problems", true)).toEqual({ category: "Water & Resources", type: "Canal maintenance problems", typeLabel: "Canal maintenance problems" });
    expect(grievanceClassification(options, "Water & Resources", "", false)).toEqual({ category: "Water & Resources", type: "", typeLabel: "" });
  });
});
