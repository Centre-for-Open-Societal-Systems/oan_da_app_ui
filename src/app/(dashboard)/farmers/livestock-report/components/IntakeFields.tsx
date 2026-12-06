"use client";

import { DatePicker } from "@/components/ui/DatePicker";
import { Input } from "@/components/ui/Input";
import { RadioGroup } from "@/components/ui/RadioGroup";
import { Select } from "@/components/ui/Select";
import {
  displayValue,
  fieldChoices,
  GEO_LEVELS,
  geoCodeKey,
  geoNameKey,
  isFieldRequired,
  todayIso,
  useGeoOptions,
  type GeoLevel,
  type IntakeCatalogs,
  type IntakeChoice,
  type IntakeField,
  type IntakeRow,
  type IntakeSection,
} from "@/features/registryIntake";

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
}

/** One field of a registry intake form, drawn by its widget kind. The screen holds strings; buildSectionRecords types them. */
export function IntakeFieldInput(props: IntakeFieldInputProps) {
  const { id, field, row, error, hint } = props;
  return (
    <div className={error ? "field-invalid flex min-w-0 flex-col gap-1.5" : "flex min-w-0 flex-col gap-1.5"}>
      <label htmlFor={id} className={LABEL}>
        <span className="min-w-0">
          {field.label} {isFieldRequired(field, row) && <span className="text-danger">*</span>}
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

function Control({ id, section, field, row, onChange, catalogs, animals }: IntakeFieldInputProps) {
  const value = row[field.name] ?? "";
  if (field.readOnly || field.kind === "age") {
    return <Input id={id} value={displayValue(field, value, catalogs)} readOnly placeholder="Filled by the form" className={READ_ONLY} />;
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
    case "animal":
      return <Choices id={id} label={field.label} value={value} onChange={onChange} choices={animals} />;
    case "date":
      return <DatePicker id={id} value={value} onChange={onChange} minDate={field.minDate} maxDate={field.pastOnly ? todayIso() : undefined} placeholder={`Select ${field.label.toLowerCase()}`} />;
    case "number":
      return <Input id={id} type="number" inputMode={field.integer ? "numeric" : "decimal"} step={field.integer ? 1 : "any"} value={value} onChange={(e) => onChange(e.target.value)} placeholder="0" />;
    default:
      return <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} placeholder={field.placeholder ?? `Enter ${field.label.toLowerCase()}`} />;
  }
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
 */
export function IntakeGeoPicker({ id, field, row, onPatch, error }: { id: string; field: IntakeField; row: IntakeRow; onPatch: (patch: IntakeRow) => void; error?: string }) {
  const pick = (level: GeoLevel, code: string, name: string) => {
    // A new level empties the levels under it: they belong to the old parent.
    const below = GEO_LEVELS.slice(GEO_LEVELS.findIndex((l) => l.key === level) + 1).flatMap((l) => [[geoCodeKey(l.key), ""], [geoNameKey(l.key), ""]]);
    onPatch({ [geoCodeKey(level)]: code, [geoNameKey(level)]: name, ...Object.fromEntries(below), [field.name]: level === "kebele" ? code : "" });
  };
  return (
    <div id={id} className="col-span-full flex flex-col gap-2">
      <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-4">
        {GEO_LEVELS.map(({ key }, i) => (
          <GeoLevelSelect key={key} level={key} parent={i === 0 ? undefined : row[geoCodeKey(GEO_LEVELS[i - 1].key)]} row={row} onPick={pick} />
        ))}
      </div>
      {error && <p className="text-[12px] text-danger">{error}</p>}
    </div>
  );
}
