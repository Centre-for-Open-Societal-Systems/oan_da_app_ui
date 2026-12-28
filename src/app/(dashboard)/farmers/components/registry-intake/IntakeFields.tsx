"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { DatePicker } from "@/components/ui/DatePicker";
import { Input } from "@/components/ui/Input";
import { MultiSelectDropdown } from "@/components/ui/MultiSelectDropdown";
import { RadioGroup } from "@/components/ui/RadioGroup";
import { Select } from "@/components/ui/Select";
import {
  displayValue,
  fieldChoices,
  GEO_LEVELS,
  geoCodeKey,
  geoNameKey,
  clusterPlanLabel,
  clusterPlansOf,
  earlierRecords,
  heldClusterPlan,
  heldPlan,
  heldSowingLand,
  isBlank,
  isFieldRequired,
  landPatch,
  lockedGeoPatch,
  multiValue,
  multiValues,
  planPatch,
  recordField,
  sowingLands,
  sowingPatch,
  sowingSource,
  todayIso,
  useGeoOptions,
  type GeoLevel,
  type IntakeCatalogs,
  type EarlierRecord,
  type IntakeChoice,
  type IntakeField,
  type IntakeForm,
  type IntakeLand,
  type IntakeRow,
  type IntakeSection,
  type IntakeValues,
  type StageRow,
} from "@/features/registryIntake";
import { useUserAreaPreset } from "@/features/geo";

const READ_ONLY = "cursor-not-allowed border-gray-200 bg-surface text-ink-soft hover:border-gray-200 hover:ring-0 focus:border-gray-200 focus:ring-0";
const LABEL = "min-h-[32px] sm:min-h-[36px] flex flex-wrap items-end pb-1 gap-1.5 text-[13px] sm:text-[13.5px] font-medium text-ink leading-tight";

interface IntakeFieldInputProps {
  id: string;
  section: IntakeSection;
  field: IntakeField;
  /** The row with the form's worked-out values (deriveValues). */
  row: IntakeRow;
  onChange: (value: string) => void;
  error?: string;
  catalogs: IntakeCatalogs;
  /** What an animal picker offers: the rows of its source section. */
  animals: IntakeChoice[];
  /** Said under the field when it has nothing wrong: why a picker is empty and where its rows come from. */
  hint?: string;
  /** The screen itself fills this field (the subject's id from the search): shown read-only, whatever the form says. */
  locked?: boolean;
}

/** One field of a registry intake form, drawn by its widget kind. The screen holds strings; buildSectionRecords types them. */
export function IntakeFieldInput(props: IntakeFieldInputProps) {
  const { id, field, row, error, hint } = props;
  return (
    <div className={error ? "field-invalid flex min-w-0 flex-col gap-1.5" : "flex min-w-0 flex-col gap-1.5"}>
      <label htmlFor={id} className={LABEL}>
        <span className="min-w-0">
          {/* Mandatory as the form says it (widget-required, or a require rule that holds), also on a field shown read-only. */}
          {field.label} {(field.required || isFieldRequired(field, row)) && <span className="text-danger">*</span>}
        </span>
      </label>
      <Control {...props} />
      {error && <p className="mt-0.5 text-[12px] text-danger">{error}</p>}
      {hint && <p className="mt-0.5 text-[12px] text-muted">{hint}</p>}
    </div>
  );
}

function Choices({ id, label, value, onChange, choices }: { id: string; label: string; value: string; onChange: (v: string) => void; choices: IntakeChoice[] }) {
  // A value the list does not hold must still show, or the field would look empty.
  const all = value && !choices.some((c) => c.value === value) ? [{ value, label: value }, ...choices] : choices;
  return (
    <Select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Select {label.toLowerCase()}</option>
      {all.map((c) => (
        <option key={c.value} value={c.value}>
          {c.label}
        </option>
      ))}
    </Select>
  );
}

/** The later of two ISO dates (YYYY-MM-DD), either of which may be missing. */
const laterDate = (a?: string, b?: string): string | undefined => (a && b ? (a > b ? a : b) : a || b || undefined);

function Control({ id, section, field, row, onChange, catalogs, animals, locked }: IntakeFieldInputProps) {
  const value = row[field.name] ?? "";
  // Read-only as the form says it (widget-readonly), a worked-out age, or a field the screen fills itself.
  if (field.readOnly || locked || field.kind === "age") {
    return <Input id={id} value={displayValue(field, value, catalogs, row)} readOnly placeholder="Filled by the form" className={READ_ONLY} />;
  }
  switch (field.kind) {
    case "select":
      return <Choices id={id} label={field.label} value={value} onChange={onChange} choices={fieldChoices(section, field, row, catalogs)} />;
    case "radio": {
      const options = field.options ?? [];
      return (
        <RadioGroup
          id={id}
          label={field.label}
          value={options.find((o) => o.value === value)?.label ?? ""}
          onChange={(label) => onChange(options.find((o) => o.label === label)?.value ?? "")}
          options={options.map((o) => o.label)}
        />
      );
    }
    case "multi": {
      // The dropdown shows names; the row keeps the stored values (value_id / value_code) as a list.
      const choices = fieldChoices(section, field, row, catalogs);
      const labelOf = (v: string) => choices.find((c) => c.value === v)?.label ?? v;
      const valueOf = (label: string) => choices.find((c) => c.label === label)?.value ?? label;
      return (
        <MultiSelectDropdown
          id={id}
          placeholder={`Select ${field.label.toLowerCase()}`}
          options={choices.map((c) => c.label)}
          selected={multiValues(value).map(labelOf)}
          onChange={(labels) => onChange(multiValue(labels.map(valueOf)))}
        />
      );
    }
    case "animal":
      return <Choices id={id} label={field.label} value={value} onChange={onChange} choices={animals} />;
    case "date":
      return <DatePicker id={id} value={value} onChange={onChange} minDate={laterDate(field.minDate, field.notBefore ? row[field.notBefore.field] : undefined)} maxDate={field.pastOnly ? todayIso() : undefined} displayFormat={field.dateFormat} placeholder={`Select ${field.label.toLowerCase()}`} />;
    case "number":
      // Never below zero: the arrows and the wheel stop at 0 (min), the minus key does nothing, and a negative value
      // pasted in is not taken, so the browser's own range check never stops the form. checkField still refuses one.
      return (
        <Input
          id={id}
          type="number"
          inputMode={field.integer ? "numeric" : "decimal"}
          min={0}
          step={field.integer ? 1 : "any"}
          value={value}
          onKeyDown={(e) => e.key === "-" && e.preventDefault()}
          onChange={(e) => !e.target.value.trim().startsWith("-") && onChange(e.target.value)}
          placeholder="0"
        />
      );
    default:
      return <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} placeholder={field.placeholder ?? `Enter ${field.label.toLowerCase()}`} />;
  }
}

/** The farmer's plots for a land picker, as the screen reads them. */
export type IntakeLandsState = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; lands: IntakeLand[] };

const HINT = "mt-0.5 text-[12px] text-muted";
const ALERT = "mt-0.5 text-[12px] text-danger";
const LINK = "text-[12px] font-semibold text-ink underline hover:text-brand-green";

function TryAgain({ onClick }: { onClick?: () => void }) {
  return onClick ? (
    <button type="button" onClick={onClick} className={LINK}>
      Try again
    </button>
  ) : null;
}

function FieldLabel({ id, field, row }: { id: string; field: IntakeField; row: IntakeRow }) {
  return (
    <label htmlFor={id} className={LABEL}>
      <span className="min-w-0">
        {field.label} {(field.required || isFieldRequired(field, row)) && <span className="text-danger">*</span>}
      </span>
    </label>
  );
}

interface IntakeLandPickerProps {
  id: string;
  section: IntakeSection;
  field: IntakeField;
  row: IntakeRow;
  lands: IntakeLandsState;
  /** Reads the lands again, after they could not be read. */
  onRetry?: () => void;
  /** The change to the row (landPatch), with the land picked (null for none). */
  onPatch: (patch: IntakeRow, land: IntakeLand | null) => void;
  error?: string;
  /** Said under the picker: the cluster plans of the land picked, an earlier record of it. */
  children?: ReactNode;
}

/**
 * A land picker (oan-land-picker): one of the subject's plots, the rows of their Holdings and Plots. Picking a plot
 * fills the oan-fill "land" columns of its part of the row and marks it registered (landPatch).
 */
export function IntakeLandPicker({ id, section, field, row, lands, onRetry, onPatch, error, children }: IntakeLandPickerProps) {
  const list = lands.status === "ready" ? lands.lands : [];
  const value = row[field.name] ?? "";
  // A plot held but not listed (a restored draft, a plot since removed) still shows, or the field would look empty.
  const all = value && !list.some((l) => l.id === value) && lands.status !== "loading" ? [{ id: value, label: value, values: {} }, ...list] : list;
  const hint = lands.status === "ready" && list.length === 0 ? "The farmer has no lands in the Farmer Registry." : undefined;
  return (
    <div className={error ? "field-invalid flex min-w-0 flex-col gap-1.5" : "flex min-w-0 flex-col gap-1.5"}>
      <FieldLabel id={id} field={field} row={row} />
      <Select
        id={id}
        value={value}
        disabled={lands.status === "loading"}
        onChange={(e) => {
          const land = list.find((l) => l.id === e.target.value) ?? null;
          onPatch(landPatch(section, field, land), land);
        }}
      >
        <option value="">{lands.status === "loading" ? "Loading lands…" : "Choose a land"}</option>
        {all.map((l) => (
          <option key={l.id} value={l.id}>
            {l.label}
          </option>
        ))}
      </Select>
      {lands.status === "error" && (
        <div className="mt-0.5 flex flex-col items-start gap-1">
          <p className="text-[12px] text-danger">{lands.message}</p>
          <TryAgain onClick={onRetry} />
        </div>
      )}
      {error && <p className={ALERT}>{error}</p>}
      {!error && hint && <p className={HINT}>{hint}</p>}
      {children}
    </div>
  );
}

/** The farmer's earlier records for a picker: being read, not readable, read, or not askable yet (why). */
export type IntakePlansState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; rows: StageRow[] }
  | { status: "waiting"; message: string };

/** The records a picker offers from what was read (none until it is read). */
export const plansOf = (plans: IntakePlansState, field: IntakeField): EarlierRecord[] => (plans.status === "ready" && field.earlier ? earlierRecords(plans.rows, field.earlier) : []);

interface IntakePlanPickerProps {
  id: string;
  section: IntakeSection;
  field: IntakeField;
  row: IntakeRow;
  plans: IntakePlansState;
  catalogs: IntakeCatalogs;
  onRetry?: () => void;
  onPatch: (patch: IntakeRow) => void;
  error?: string;
}

/**
 * A land picker whose row starts from the farmer's earlier record (its question holds Yes): "Land ID 6f1c… · Belg ·
 * Field Pea · 1.5 hectares". Picking one copies the record's filled columns into the row (planPatch). With no record
 * for the crop year and season, says so: the answer is to be changed to go on.
 */
export function IntakePlanPicker({ id, section, field, row, plans, catalogs, onRetry, onPatch, error }: IntakePlanPickerProps) {
  const list = plansOf(plans, field);
  const prefix = field.earlier?.prefix ?? "";
  const nameOf = (column: string, rec: EarlierRecord) => {
    const f = section.fields.find((c) => c.name === `${prefix}${column}`) ?? section.fields.find((c) => c.name === column);
    const value = recordField(rec.row, column);
    return f && value ? displayValue(f, value, catalogs, { ...row, ...planPatch(field, rec) }) : value;
  };
  const labelOf = (rec: EarlierRecord) => {
    const area = ["planned_area", "actual_crop_area", "area_sown", "land_area", "cluster_area_hectare"].map((c) => recordField(rec.row, c)).find(Boolean);
    return [`Land ID ${rec.land}`, recordField(rec.row, "cluster_name"), nameOf("season", rec), nameOf("commodity", rec), area ? `${Number(area)} hectares` : ""].filter(Boolean).join(" · ");
  };
  const plansOnly = (field.earlier?.stages ?? []).every((s) => s === "planning");
  const held = heldPlan(list, field, row);
  const message =
    plans.status === "waiting" || plans.status === "error"
      ? plans.message
      : plans.status === "ready" && list.length === 0
        ? "There is no approved record for this crop year and season; change the answer to go on."
        : undefined;
  return (
    <div className={error ? "field-invalid flex min-w-0 flex-col gap-1.5" : "flex min-w-0 flex-col gap-1.5"}>
      <FieldLabel id={id} field={field} row={row} />
      <Select id={id} value={held?.key ?? ""} disabled={plans.status !== "ready" || list.length === 0} onChange={(e) => onPatch(planPatch(field, list.find((r) => r.key === e.target.value) ?? null))}>
        <option value="">{plans.status === "loading" ? "Looking for earlier records…" : plansOnly ? "Choose a plan (land, season and crop)" : "Choose an earlier record (land, season and crop)"}</option>
        {list.map((rec) => (
          <option key={rec.key} value={rec.key}>
            {labelOf(rec)}
          </option>
        ))}
      </Select>
      {message && (
        <div className="mt-0.5 flex flex-col items-start gap-1">
          <p className={ALERT}>{message}</p>
          {plans.status !== "waiting" && <TryAgain onClick={onRetry} />}
        </div>
      )}
      {error && <p className={ALERT}>{error}</p>}
    </div>
  );
}

/**
 * Under the land picker of an oan-cluster-plan table: the approved cluster plans of the land picked. One plan fills the
 * row by itself (the screen does, on picking the land); several are chosen here. Says when they could not be read.
 */
export function IntakeClusterPlanChoice({ field, row, landIds, plans, onRetry, onPick }: { field: IntakeField; row: IntakeRow; landIds: string[]; plans: IntakePlansState; onRetry?: () => void; onPick: (rec: EarlierRecord) => void }) {
  if (plans.status === "error") {
    return (
      <div className="mt-0.5 flex flex-col items-start gap-1">
        <p className={ALERT}>The approved cluster plans could not be read.</p>
        <TryAgain onClick={onRetry} />
      </div>
    );
  }
  if (plans.status === "loading" && !isBlank(row[field.name])) return <p className={HINT}>Looking for the approved cluster plans…</p>;
  const mine = clusterPlansOf(plansOf(plans, field), landIds);
  const held = heldClusterPlan(mine, field, row);
  // One plan fills the row when the land is picked; it is offered here too when it came in after that.
  if (!mine.length || (mine.length === 1 && held)) return null;
  return (
    <div className="mt-1 flex flex-col gap-1">
      <label className="text-[12.5px] font-medium text-ink" htmlFor={`${field.name}-cluster-plan`}>
        Choose an approved cluster plan
      </label>
      <Select
        id={`${field.name}-cluster-plan`}
        value={held?.key ?? ""}
        onChange={(e) => {
          const rec = mine.find((r) => r.key === e.target.value);
          if (rec) onPick(rec);
        }}
      >
        <option value="">Choose a cluster plan</option>
        {mine.map((rec) => (
          <option key={rec.key} value={rec.key}>
            {clusterPlanLabel(rec)}
          </option>
        ))}
      </Select>
    </div>
  );
}

/**
 * Under the land picker of a row that answered No: its land and crop are of an earlier record all the same. The user
 * may take it, which answers Yes and fills the row from it.
 */
export function IntakeOverlookedPlan({ onUse }: { onUse: () => void }) {
  return (
    <div className="mt-0.5 flex flex-col items-start gap-1">
      <p className={ALERT}>An approved record exists for this land and crop; change the answer to use it.</p>
      <button type="button" onClick={onUse} className={LINK}>
        Use the earlier record
      </button>
    </div>
  );
}

/**
 * The land of a table about the Sowing rows (oan-sowing "land"): one of the lands the form's Sowing rows hold, "Land ID
 * L-1 · Field Pea · Clustered · Adi cluster". Picking one writes its land, cluster status, cluster name and crop.
 */
export function IntakeSowingPicker({ id, form, section, field, row, values, catalogs, onPatch, error }: { id: string; form: IntakeForm; section: IntakeSection; field: IntakeField; row: IntakeRow; values: IntakeValues; catalogs: IntakeCatalogs; onPatch: (patch: IntakeRow) => void; error?: string }) {
  const lands = sowingLands(form, values, section);
  const source = sowingSource(form, section);
  const named = (role: string, value: string) => {
    const f = section.fields.find((c) => c.sowing === role) ?? source?.fields.find((c) => c.name === role);
    return f && value ? displayValue(f, value, catalogs) : value;
  };
  const held = heldSowingLand(lands, section, row);
  const value = row[field.name] ?? "";
  const stale = !held && !!value.trim();
  return (
    <div className={error ? "field-invalid flex min-w-0 flex-col gap-1.5" : "flex min-w-0 flex-col gap-1.5"}>
      <FieldLabel id={id} field={field} row={row} />
      <Select id={id} value={held?.key ?? (stale ? "@held" : "")} onChange={(e) => onPatch(sowingPatch(section, lands.find((l) => l.key === e.target.value) ?? null))}>
        <option value="">Choose a land and crop</option>
        {stale && <option value="@held">{`Land ID ${value}`}</option>}
        {lands.map((l) => (
          <option key={l.key} value={l.key}>
            {[`Land ID ${l.land}`, l.commodity && named("commodity", l.commodity), named("cluster_status", l.status), l.clusterName].filter(Boolean).join(" · ")}
          </option>
        ))}
      </Select>
      {!lands.length && <p className={ALERT}>Enter the land in the Sowing details first; it can then be chosen here.</p>}
      {lands.length > 0 && stale && !error && <p className={ALERT}>The Sowing details no longer have this land with this crop and cluster; choose the land again.</p>}
      {error && <p className={ALERT}>{error}</p>}
    </div>
  );
}

/**
 * A map point whose coordinates go to other columns of the row (oan-geo-point with oan-row-paths): the device's
 * location, written into those columns (crop latitude and longitude), which show it read-only.
 */
export function IntakePointPicker({ id, field, row, onPatch, error }: { id: string; field: IntakeField; row: IntakeRow; onPatch: (patch: IntakeRow) => void; error?: string }) {
  const [status, setStatus] = useState<string | null>(null);
  const point = field.point!;
  const held = [row[point.latitude], row[point.longitude]].every((v) => (v ?? "").trim());
  const locate = () => {
    if (!navigator.geolocation) return setStatus("This device cannot give a location.");
    setStatus("Finding the location…");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        onPatch({ [point.latitude]: coords.latitude.toFixed(6), [point.longitude]: coords.longitude.toFixed(6) });
        setStatus(null);
      },
      (err) => setStatus(err.message || "The location could not be read."),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };
  return (
    <div id={id} className={error ? "field-invalid flex min-w-0 flex-col gap-1.5" : "flex min-w-0 flex-col gap-1.5"}>
      <span className={LABEL}>
        <span className="min-w-0">
          {field.label} {field.required && <span className="text-danger">*</span>}
        </span>
      </span>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" disabled={field.readOnly} onClick={locate} className="px-4 py-2 text-[13px] font-semibold">
          {held ? "Update to my location" : "Use my current location"}
        </Button>
        {held && !field.readOnly && (
          <button type="button" onClick={() => onPatch({ [point.latitude]: "", [point.longitude]: "" })} className="text-[12.5px] font-semibold text-muted underline hover:text-ink">
            Clear
          </button>
        )}
      </div>
      <p className="mt-0.5 text-[12px] text-muted">{status ?? (held ? `${row[point.latitude]}, ${row[point.longitude]}` : "Stand at the crop and use the device's location.")}</p>
      {error && <p className="mt-0.5 text-[12px] text-danger">{error}</p>}
    </div>
  );
}

function GeoLevelSelect({ level, parent, row, onPick }: { level: GeoLevel; parent: string | undefined; row: IntakeRow; onPick: (level: GeoLevel, code: string, name: string) => void }) {
  const options = useGeoOptions(level, parent);
  const code = row[geoCodeKey(level)] ?? "";
  // A place restored from a draft shows before its list is read.
  const all = code && !options.some((o) => o.code === code) ? [{ code, name: row[geoNameKey(level)] || code }, ...options] : options;
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={`geo-${level}`} className={`${LABEL} capitalize`}>
        {level} <span className="text-danger">*</span>
      </label>
      <Select id={`geo-${level}`} value={code} onChange={(e) => onPick(level, e.target.value, all.find((o) => o.code === e.target.value)?.name ?? "")}>
        <option value="">Select {level}</option>
        {all.map((o) => (
          <option key={o.code} value={o.code}>
            {o.name}
          </option>
        ))}
      </Select>
    </div>
  );
}

/**
 * The form's place picker (geo-hierarchy): Region > Zone > Woreda > Kebele from the geo Master Data, each level under
 * the one picked above it. The field itself holds the Kebele's id; the levels above are kept for the place chain.
 * The levels GET /me gives are the user's own: filled in, not shown, and summed up in one line; only the levels /me
 * leaves out are picked (a DA posted to a Kebele picks nothing).
 */
export function IntakeGeoPicker({ id, field, row, onPatch, error }: { id: string; field: IntakeField; row: IntakeRow; onPatch: (patch: IntakeRow) => void; error?: string }) {
  const preset = useUserAreaPreset();
  const patch = lockedGeoPatch(preset, row, field.name);
  const patchKey = patch ? JSON.stringify(patch) : "";
  useEffect(() => {
    if (patchKey) onPatch(JSON.parse(patchKey) as IntakeRow);
    // onPatch is a new function each render; patchKey stands for the patch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patchKey]);

  const pick = (level: GeoLevel, code: string, name: string) => {
    // A new level empties the levels under it: they belong to the old parent.
    const below = GEO_LEVELS.slice(GEO_LEVELS.findIndex((l) => l.key === level) + 1).flatMap((l) => [[geoCodeKey(l.key), ""], [geoNameKey(l.key), ""]]);
    onPatch({ [geoCodeKey(level)]: code, [geoNameKey(level)]: name, ...Object.fromEntries(below), [field.name]: level === "kebele" ? code : "" });
  };
  const open = GEO_LEVELS.map((l, i) => ({ ...l, i })).filter(({ key }) => !preset[key]);
  const own = GEO_LEVELS.filter(({ key }) => preset[key]).map(({ key }) => row[geoNameKey(key)] || preset[key]!.name || preset[key]!.code);
  return (
    <div id={id} className="col-span-full flex flex-col gap-2">
      {own.length > 0 && <p className="text-[12.5px] text-muted">Your area: {own.join(" › ")}</p>}
      {open.length > 0 && (
        <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-4">
          {open.map(({ key, i }) => (
            <GeoLevelSelect key={key} level={key} parent={i === 0 ? undefined : row[geoCodeKey(GEO_LEVELS[i - 1].key)]} row={row} onPick={pick} />
          ))}
        </div>
      )}
      {error && <p className="text-[12px] text-danger">{error}</p>}
    </div>
  );
}
