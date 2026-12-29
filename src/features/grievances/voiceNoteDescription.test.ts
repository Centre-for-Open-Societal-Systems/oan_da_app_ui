import { describe, expect, it } from "vitest";
import { grievanceClassification, grievanceDescription, grievanceTypesOf, isVoiceNote, otherCategoryOf, VOICE_NOTE_DESCRIPTION, type GrievanceOptions } from "./api";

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
      { value: "Inputs", label: "Agricultural inputs", subcategories: [{ value: "Late delivery", label: "Late delivery" }, { value: "GT-IN-OTHER", label: "Other" }] },
      { value: "099", label: "Other", subcategories: [{ value: "GT-OTHER", label: "Others" }, { value: "GT-1", label: "Late answer" }] },
    ],
    grievanceTypes: [],
    statuses: [],
    submitterTypes: [],
  };

  it("finds the service's own Other category and a category's types", () => {
    expect(otherCategoryOf(options)).toBe("099");
    expect(otherCategoryOf({ ...options, categories: options.categories.slice(0, 2) })).toBeUndefined();
    expect(otherCategoryOf(null)).toBeUndefined();
    expect(grievanceTypesOf(options, "099").map((t) => t.value)).toEqual(["GT-OTHER", "GT-1"]);
  });

  it("keeps the category on screen and sends its own Other type for an empty type", () => {
    expect(grievanceClassification(options, "099", "", true)).toEqual({ category: "099", type: "GT-OTHER", typeLabel: "Others" });
    // A category the DA picked is never replaced.
    expect(grievanceClassification(options, "Inputs", "", true)).toEqual({ category: "Inputs", type: "GT-IN-OTHER", typeLabel: "Other" });
  });

  it("makes nothing up: a category without an Other type, or lists that did not load, still need a type", () => {
    expect(grievanceClassification(options, "Water & Resources", "", true)).toEqual({ category: "Water & Resources", type: "", typeLabel: "" });
    expect(grievanceClassification(null, "", "", true)).toEqual({ category: "", type: "", typeLabel: "" });
  });

  it("keeps what was chosen, and fills nothing without a voice note", () => {
    expect(grievanceClassification(options, "Water & Resources", "Canal maintenance problems", true)).toEqual({ category: "Water & Resources", type: "Canal maintenance problems", typeLabel: "Canal maintenance problems" });
    expect(grievanceClassification(options, "099", "", false)).toEqual({ category: "099", type: "", typeLabel: "" });
  });
});
