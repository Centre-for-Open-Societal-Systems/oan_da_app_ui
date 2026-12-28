import { describe, expect, it } from "vitest";
import { createTranslator } from "./translate";

const translate = createTranslator({
  Save: "አስቀምጥ",
  Email: "ኢሜይል",
  farmers: "አርሶ አደሮች",
  Region: "ክልል",
  "Request failed ({status}).": "ጥያቄው አልተሳካም ({status})።",
  "Select {subject}": "{subject} ይምረጡ",
  "{count} {label}": "{label} {count}",
});

describe("createTranslator", () => {
  it("translates a text of the sheet and leaves any other text alone", () => {
    expect(translate("Save")).toBe("አስቀምጥ");
    expect(translate("Alex Carter")).toBe("Alex Carter");
    expect(translate("FR-5892094735")).toBe("FR-5892094735");
    expect(translate("12,450")).toBe("12,450");
  });

  it("matches the exact text only", () => {
    expect(translate("save")).toBe("save");
    expect(translate("Save all")).toBe("Save all");
  });

  it("keeps the spaces around a piece of a sentence", () => {
    expect(translate(" farmers")).toBe(" አርሶ አደሮች");
    expect(translate("Save ")).toBe("አስቀምጥ ");
  });

  it("keeps the mark after a label", () => {
    expect(translate("Email:")).toBe("ኢሜይል:");
    expect(translate("Email *")).toBe("ኢሜይል *");
  });

  it("fills a sentence with values, in the order of the translation", () => {
    expect(translate("Request failed (502).")).toBe("ጥያቄው አልተሳካም (502)።");
    expect(translate("Select Region")).toBe("ክልል ይምረጡ");
  });

  it("ignores a source that is only placeholders: it would match everything", () => {
    expect(translate("Abebe Kebede")).toBe("Abebe Kebede");
  });
});
