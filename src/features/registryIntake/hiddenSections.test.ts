import { describe, expect, it } from "vitest";
import { readIntakeForm, withoutSections } from "./form";

const section = (id: string, title: string) => ({
  section_id: id,
  section_register_id: "own",
  section_ui_schema: { "section-title": title, panels: [{ widgets: [{ "column-key": id, widget: "text", "widget-data-path": id, "widget-label": id }] }] },
});

// The steps of a cropsown form (Planning intake form, 2026-12-28).
const form = readIntakeForm({
  form_id: "f",
  register_id: "own",
  intake_form: {
    tabs: [{ sections: [section("farmer", "Enter either Farmer ID or FAN"), section("season", "Production season"), section("location", "Crop location")] }],
  },
});

describe("withoutSections", () => {
  it("leaves out the sections named by title, whatever their case and spaces", () => {
    expect(withoutSections(form, ["  crop LOCATION "]).sections.map((s) => s.title)).toEqual(["Enter either Farmer ID or FAN", "Production season"]);
  });

  it("leaves out a section named by its id", () => {
    expect(withoutSections(form, ["location"]).sections.map((s) => s.id)).toEqual(["farmer", "season"]);
  });

  it("keeps the same form when nothing it has is named", () => {
    expect(withoutSections(form, undefined)).toBe(form);
    expect(withoutSections(form, [])).toBe(form);
    expect(withoutSections(form, ["Harvest"])).toBe(form);
  });

  it("never leaves a form without a step", () => {
    expect(withoutSections(form, ["Enter either Farmer ID or FAN", "Production season", "Crop location"])).toBe(form);
  });
});
