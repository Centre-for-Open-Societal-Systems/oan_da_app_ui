import { describe, expect, it } from "vitest";
import { readIntakeForm } from "./form";
import { dateOrderErrors, validateIntake } from "./rules";

const date = (key: string, label: string, extra: Record<string, unknown> = {}) => ({ "column-key": key, widget: "date", "widget-data-path": key, "widget-label": label, ...extra });

const formOf = (widgets: Record<string, unknown>[]) =>
  readIntakeForm({
    form_id: "f",
    register_id: "own",
    intake_form: { tabs: [{ sections: [{ section_id: "plan", section_register_id: "own", section_ui_schema: { panels: [{ widgets }] } }] }] },
  });

// The Start date / End date of a cropsown planning row (2026-12-28).
const form = formOf([date("start_date", "Start date"), date("end_date", "End date")]);
const section = form.sections[0];

describe("start and end dates", () => {
  it("ties an end date to its start date when the form does not", () => {
    expect(section.fields.find((f) => f.name === "end_date")?.notBefore).toEqual({ field: "start_date", message: "End date cannot be before Start date." });
    expect(section.fields.find((f) => f.name === "start_date")?.notBefore).toBeUndefined();
  });

  it("keeps what the form itself says", () => {
    const own = formOf([date("start_date", "Start date"), date("end_date", "End date", { "widget-data-validation": { notBeforeField: "start_date", notBeforeFieldMessage: "Ends too early." } })]);
    expect(own.sections[0].fields.find((f) => f.name === "end_date")?.notBefore).toEqual({ field: "start_date", message: "Ends too early." });
  });

  it("pairs other end / start and to / from names, and leaves a lone date alone", () => {
    const other = formOf([date("season_start", "Season start"), date("season_end", "Season end"), date("date_from", "From"), date("date_to", "To"), date("harvest_date", "Harvest date")]);
    const notBefore = Object.fromEntries(other.sections[0].fields.map((f) => [f.name, f.notBefore?.field]));
    expect(notBefore).toEqual({ season_start: undefined, season_end: "season_start", date_from: undefined, date_to: "date_from", harvest_date: undefined });
  });

  it("says at once when the end date is before the start date, whichever of them changed", () => {
    const wrong = { end_date: "End date cannot be before Start date." };
    expect(dateOrderErrors(section, { start_date: "2026-05-31", end_date: "2026-02-01" }, ["end_date"])).toEqual(wrong);
    expect(dateOrderErrors(section, { start_date: "2026-05-31", end_date: "2026-02-01" }, ["start_date"])).toEqual(wrong);
  });

  it("clears the message once the dates are in order, and says nothing while one is empty", () => {
    expect(dateOrderErrors(section, { start_date: "2026-02-01", end_date: "2026-05-31" }, ["start_date"])).toEqual({ end_date: undefined });
    expect(dateOrderErrors(section, { start_date: "2026-02-01", end_date: "2026-02-01" }, ["end_date"])).toEqual({ end_date: undefined });
    expect(dateOrderErrors(section, { start_date: "2026-05-31", end_date: "" }, ["start_date"])).toEqual({ end_date: undefined });
    expect(dateOrderErrors(section, { start_date: "2026-05-31" }, ["other"])).toEqual({});
  });

  it("is also checked on Save & Next", () => {
    expect(validateIntake(form, { plan: [{ start_date: "2026-05-31", end_date: "2026-02-01" }] }, "plan")).toEqual({ "plan.0.end_date": "End date cannot be before Start date." });
  });
});

// The vaccination columns of a livestock Health events row (2026-12-05).
const vaccination = formOf([
  { "column-key": "vaccine_type", widget: "select", "widget-data-path": "vaccine_type", "widget-label": "Vaccine" },
  date("given_on", "Given on"),
  {
    "column-key": "next_due_date",
    widget: "oan-next-due-date",
    "widget-data-path": "next_due_date",
    "widget-label": "Next due date",
    "widget-date-offset": { baseField: "given_on", daysKey: "interval_days", listCode: "VACCINE", optionsField: "vaccine_type" },
  },
]).sections[0];

describe("next due date", () => {
  it("is tied to the date it is worked out from", () => {
    expect(vaccination.fields.find((f) => f.name === "next_due_date")?.notBefore).toEqual({ field: "given_on", message: "Next due date cannot be before Given on." });
  });

  it("says at once when it is before Given on, and clears once it is not", () => {
    expect(dateOrderErrors(vaccination, { given_on: "2026-06-10", next_due_date: "2026-06-01" }, ["next_due_date"])).toEqual({ next_due_date: "Next due date cannot be before Given on." });
    expect(dateOrderErrors(vaccination, { given_on: "2026-06-10", next_due_date: "2026-06-01" }, ["given_on"])).toEqual({ next_due_date: "Next due date cannot be before Given on." });
    expect(dateOrderErrors(vaccination, { given_on: "2026-06-10", next_due_date: "2026-12-10" }, ["given_on"])).toEqual({ next_due_date: undefined });
  });
});
