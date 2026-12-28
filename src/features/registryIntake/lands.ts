import type { IntakeField, IntakeForm, IntakeSection } from "./form";
import type { IntakeRow } from "./rules";

// The land picker of an intake form (oan-land-picker): a field that names one of the subject's plots, picked from their
// holdings. Columns marked oan-fill "land" take the picked plot's values; one marked oan-fill "registered" says the
// plot is registered (it came from the holdings).

/** One plot the picker offers. `values` are what it puts into the row, by column-key (land_area, kebele, ...). */
export interface IntakeLand {
  id: string;
  label: string;
  values: Record<string, string>;
  /** Other ids of the same land an earlier record may name it by (its Land ID as people know it). */
  aliases?: string[];
}

/** Whether any section of the form has a land picker: the subject's plots are read only then. */
export const formHasLandPicker = (form: IntakeForm): boolean => form.sections.some((s) => s.fields.some((f) => f.landPicker));

/**
 * The change to a row when a plot is picked in `picker`: the picker takes the plot's id, every oan-fill "land" column of
 * its part of the row the plot's value, and its oan-fill "registered" column the option whose stored value is false
 * (is_plot_not_registered: false). A cluster column takes the value without its prefix (cluster_region: the plot's
 * region). With no plot (`null`) every one of those columns is emptied.
 */
export function landPatch(section: IntakeSection, picker: IntakeField, land: IntakeLand | null): IntakeRow {
  const patch: IntakeRow = { [picker.name]: land?.id ?? "" };
  const prefix = picker.name.startsWith("cluster_") ? "cluster_" : "";
  for (const field of section.fields) {
    if (field.name === picker.name || (field.part ?? picker.name) !== picker.name) continue;
    const own = prefix && field.name.startsWith(prefix) ? field.name.slice(prefix.length) : field.name;
    if (field.fill === "land") patch[field.name] = land?.values[own] ?? land?.values[field.name] ?? "";
    else if (field.fill === "registered") patch[field.name] = land ? (field.options?.find((o) => o.raw === false)?.value ?? "") : "";
  }
  return patch;
}
