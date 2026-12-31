"use client";

import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { DatePicker } from "@/components/ui/DatePicker";
import { TimePicker } from "@/components/ui/TimePicker";
import { todayIso } from "@/lib/utils";
import type { BatchVisitItem } from "../visitsApi";
import { DURATIONS, durationMinutes, isPastTimeToday, VISIT_TYPES, type FarmerVisitDetails } from "./planVisit";

/** The details of one visit that the result's Edit can change. */
export type VisitItemDetails = Pick<BatchVisitItem, "visit_type" | "priority" | "date" | "time" | "duration_min" | "purpose">;

interface VisitWhenFieldsProps {
  /** Unique per farmer, keeps the input ids apart. */
  idPrefix: string;
  value: FarmerVisitDetails;
  onChange: (patch: Partial<FarmerVisitDetails>) => void;
}

// One farmer's date, time, duration and purpose: on their card in a batch, and in the result's Edit.
export function VisitWhenFields({ idPrefix, value, onChange }: VisitWhenFieldsProps) {
  const id = (name: string) => `${idPrefix}-${name}`;
  const pastDate = value.date !== "" && value.date < todayIso();
  const pastTime = isPastTimeToday(value.date, value.time);

  return (
    <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <FormField label="Date" htmlFor={id("date")} required hint={pastDate ? "You cannot select past date for visit" : undefined} hintTone={pastDate ? "error" : "muted"}>
          <DatePicker
            id={id("date")}
            name={id("date")}
            minDate={todayIso()}
            value={value.date}
            clearable={false}
            onChange={(date) => onChange({ date })}
            className="w-full h-9"
            required
          />
        </FormField>
        <FormField label="Time" htmlFor={id("time")} required hint={pastTime ? "For today, pick the current time or later." : undefined} hintTone={pastTime ? "error" : "muted"}>
          <TimePicker
            id={id("time")}
            name={id("time")}
            value={value.time}
            onChange={(time) => onChange({ time })}
            className="w-full h-9"
            required
          />
        </FormField>
        <FormField label="Duration" htmlFor={id("duration")}>
          <Select id={id("duration")} className="h-9" value={String(value.duration_min)} onChange={(e) => onChange({ duration_min: Number(e.target.value) })}>
            {DURATIONS.map((d) => <option key={d} value={durationMinutes(d)}>{d}</option>)}
          </Select>
        </FormField>
      </div>
      <FormField label="Purpose / objective" htmlFor={id("purpose")} required>
        <Input id={id("purpose")} className="h-9" placeholder="Enter the purpose of the visit" value={value.purpose} onChange={(e) => onChange({ purpose: e.target.value })} required />
      </FormField>
    </>
  );
}

interface VisitItemFieldsProps {
  /** Unique per farmer, keeps the input ids apart. */
  idPrefix: string;
  value: VisitItemDetails;
  onChange: (patch: Partial<VisitItemDetails>) => void;
}

// A failed visit's type, date, time, duration and purpose, edited on the batch result (priority is not asked there).
export function VisitItemFields({ idPrefix, value, onChange }: VisitItemFieldsProps) {
  return (
    <>
      <FormField label="Visit type" htmlFor={`${idPrefix}-type`}>
        <Select id={`${idPrefix}-type`} className="h-9" value={value.visit_type} onChange={(e) => onChange({ visit_type: e.target.value })}>
          {VISIT_TYPES.map((t) => <option key={t}>{t}</option>)}
        </Select>
      </FormField>
      <VisitWhenFields idPrefix={idPrefix} value={value} onChange={onChange} />
    </>
  );
}
