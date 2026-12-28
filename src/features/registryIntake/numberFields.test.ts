import { describe, expect, it } from "vitest";
import { readIntakeForm } from "./form";
import { validateIntake } from "./rules";

const number = (key: string, label: string, format?: Record<string, unknown>) => ({
  "column-key": key,
  widget: "number",
  "widget-data-path": key,
  "widget-label": label,
  ...(format ? { "widget-data-format": format } : {}),
});

// Number widgets of a cropsown planning row (2026-12-28).
const form = readIntakeForm({
  form_id: "f",
  register_id: "own",
  intake_form: {
    tabs: [
      {
        sections: [
          {
            section_id: "plan",
            section_register_id: "own",
            section_ui_schema: {
              panels: [{ widgets: [number("fertilizer_qty", "Planned Fertilizer Quantity (kg)"), number("labour", "Planned Labour", { numericType: "integer" })] }],
            },
          },
        ],
      },
    ],
  },
});

const errorsFor = (row: Record<string, string>) => validateIntake(form, { plan: [row] }, "plan");

describe("number fields", () => {
  it("refuse a value below zero", () => {
    expect(errorsFor({ fertilizer_qty: "-5", labour: "-1" })).toEqual({
      "plan.0.fertilizer_qty": "Planned Fertilizer Quantity (kg) cannot be negative.",
      "plan.0.labour": "Planned Labour cannot be negative.",
    });
    expect(errorsFor({ fertilizer_qty: "-0.5" })["plan.0.fertilizer_qty"]).toBe("Planned Fertilizer Quantity (kg) cannot be negative.");
  });

  it("take zero, positive values and an empty optional field", () => {
    expect(errorsFor({ fertilizer_qty: "0", labour: "3" })).toEqual({});
    expect(errorsFor({ fertilizer_qty: "12.5", labour: "" })).toEqual({});
  });

  it("still say a value is not a number or not whole first", () => {
    expect(errorsFor({ fertilizer_qty: "abc" })["plan.0.fertilizer_qty"]).toBe("Planned Fertilizer Quantity (kg) must be a number.");
    expect(errorsFor({ labour: "2.5" })["plan.0.labour"]).toBe("Planned Labour must be a whole number.");
  });
});
