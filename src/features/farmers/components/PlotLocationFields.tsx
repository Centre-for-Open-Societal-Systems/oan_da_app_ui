"use client";

import { useEffect, useState } from "react";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { apiPlotToPlot, fetchFarmerLandDetails, resolveFarmerInternalId } from "../farmersApi";
import type { Farmer, Plot } from "../types";
import { EMPTY_LOCATION, parseLocation, registryCode, type PlotLocation } from "./planVisit";

/**
 * The farmer's plots from GET /farmers/{internal_id}/land_details, as the Holdings tab shows them; null while loading.
 * `id` is the internal_record_id, or a Farmer-ID that is looked up in the farmer list first.
 */
function useFarmerPlots(id: string) {
  const [plots, setPlots] = useState<Plot[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    resolveFarmerInternalId(id).then(fetchFarmerLandDetails).then(
      (rows) => current && setPlots(rows.map(apiPlotToPlot).filter((p) => p.code)),
      () => {
        if (!current) return;
        setPlots([]);
        setFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [id]);
  return { plots, failed };
}

// The plot as the farmer would know it: its area and land use (the registry id is not shown).
const plotText = (p: Plot) => [p.areaHa ? `${p.areaHa} ha` : null, p.crop !== "—" ? p.crop : null].filter(Boolean).join(" · ");

/** Each plot's label; plots that would read the same (or have no area or use) add their order, e.g. "(Plot 2)". */
const plotLabels = (plots: Plot[]) => {
  const texts = plots.map(plotText);
  return texts.map((t, i) => (!t ? `Plot ${i + 1}` : texts.indexOf(t) !== texts.lastIndexOf(t) ? `${t} (Plot ${i + 1})` : t));
};

/** The picked plot as the list shows it (sent as plot_name); undefined when no plot is picked. */
const plotNameOf = (plots: Plot[] | null, code: string) => {
  const at = (plots ?? []).findIndex((p) => p.code === code);
  return at < 0 || !plots ? undefined : plotLabels(plots)[at];
};

interface RowProps {
  farmer: Farmer;
  value: PlotLocation;
  onChange: (farmer: Farmer, patch: Partial<PlotLocation>) => void;
  /** Batch: the farmer's name heads their row. */
  showName: boolean;
  /** Keeps the input ids apart when the same farmer's row is also on the (hidden) form, e.g. "edit". */
  idPrefix?: string;
}

const hasCoords = (p: Plot | undefined): p is Plot => !!p && Number.isFinite(p.lat) && Number.isFinite(p.lng);

// One farmer's location, all from GET /farmers/{id}/land_details: the plot (required) and that plot's latitude /
// longitude, read only and as the API gives them. Picking another plot shows the other's. A farmer with no registered
// plot cannot be visited (usePlanVisit refuses to plan without a plot). A farmer with one plot gets it picked.
export function PlotLocationRow({ farmer, value, onChange, showName, idPrefix = "visit" }: RowProps) {
  const registryId = farmer.internalId ?? registryCode(farmer);
  const { plots, failed } = useFarmerPlots(registryId);

  useEffect(() => {
    if (plots?.length === 1 && !value.plotRef) onChange(farmer, { plotRef: plots[0].code, plotName: plotLabels(plots)[0] });
  }, [plots, value.plotRef, farmer, onChange]);

  // Latitude / longitude are the picked plot's, from its land record; empty with no plot picked.
  const picked = plots?.find((p) => p.code === value.plotRef);
  const fromPlot = hasCoords(picked);
  const wantLat = fromPlot ? String(picked.lat) : "";
  const wantLng = fromPlot ? String(picked.lng) : "";
  useEffect(() => {
    if (!plots) return; // still loading
    if (value.lat !== wantLat || value.lng !== wantLng) onChange(farmer, { lat: wantLat, lng: wantLng });
  }, [plots, wantLat, wantLng, value.lat, value.lng, farmer, onChange]);

  const id = (name: string) => `${idPrefix}-${name}-${farmer.id}`;
  const { error } = parseLocation(value);
  const latHint = error || (fromPlot ? "From the plot's land record" : picked ? "This plot has no GPS in its land record" : "From the picked plot");
  const noPlots = !!plots && plots.length === 0;
  const placeholder = !plots ? "Loading plots…" : failed ? "Plots could not be loaded" : plots.length === 0 ? "No plots registered" : "Select a plot";

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-line p-3">
      {showName && <p className="text-[13.5px] font-semibold text-ink">{farmer.name}</p>}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FormField
          label="Plot reference"
          htmlFor={id("plot")}
          required
          hint={noPlots ? (failed ? "The farmer's plots could not be loaded, so a visit cannot be planned." : "This farmer has no registered plot, so a visit cannot be planned.") : "From the farmer's registered plots"}
          hintTone={noPlots ? "error" : "muted"}
        >
          <Select id={id("plot")} className="h-10" value={value.plotRef} onChange={(e) => onChange(farmer, { plotRef: e.target.value, plotName: plotNameOf(plots, e.target.value) })} disabled={!plots || plots.length === 0}>
            <option value="">{placeholder}</option>
            {plots &&
              plotLabels(plots).map((label, i) => (
                <option key={plots[i].code} value={plots[i].code}>
                  {label}
                </option>
              ))}
          </Select>
        </FormField>
        <div className="grid grid-cols-2 gap-3">
          <FormField label="Latitude" htmlFor={id("lat")} hint={latHint} hintTone={error ? "error" : "muted"}>
            <Input id={id("lat")} className="h-10 cursor-not-allowed bg-surface text-ink-soft" value={value.lat} placeholder="—" readOnly aria-readonly="true" tabIndex={-1} />
          </FormField>
          <FormField label="Longitude" htmlFor={id("lng")}>
            <Input id={id("lng")} className="h-10 cursor-not-allowed bg-surface text-ink-soft" value={value.lng} placeholder="—" readOnly aria-readonly="true" tabIndex={-1} />
          </FormField>
        </div>
      </div>
    </div>
  );
}

interface PlotLocationFieldsProps {
  selected: Farmer[];
  /** Each farmer's location, by farmer id. */
  values: Record<string, PlotLocation>;
  onChange: (farmer: Farmer, patch: Partial<PlotLocation>) => void;
}

// Location of the visit in two parts, Plot reference and the plot's Latitude / Longitude: one row per picked farmer.
export function PlotLocationFields({ selected, values, onChange }: PlotLocationFieldsProps) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-[14px] font-medium text-ink">Location</legend>
      {selected.length === 0 ? (
        <p className="text-[13px] text-muted">Select a farmer first.</p>
      ) : (
        selected.map((f) => <PlotLocationRow key={f.id} farmer={f} value={values[f.id] ?? EMPTY_LOCATION} onChange={onChange} showName={selected.length > 1} />)
      )}
    </fieldset>
  );
}
