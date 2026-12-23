import { useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { DatePicker } from "@/components/ui/DatePicker";
import { TimePicker } from "@/components/ui/TimePicker";
import { todayIso } from "@/lib/utils";
import type { Farmer } from "../types";
import { Checkbox } from "@/components/ui/Checkbox";
import { DURATIONS, farmerMobile, isPastTimeToday, mobileProblem, nowHm, PRIORITY_LEVELS, visitMobile, type PlotLocation, type PriorityLevel, type TypedMobiles, type VisitPreset } from "./planVisit";
import { PlotLocationFields } from "./PlotLocationFields";

interface VisitDetailsFieldsProps {
  selected: Farmer[];
  preset: VisitPreset | undefined;
  isSchedule: boolean;
  /** A batch: date, time, duration, purpose, location and mobile number are on each farmer's card, not here. */
  batch?: boolean;
  /** Each farmer's plot reference and latitude / longitude, by farmer id. */
  locations: Record<string, PlotLocation>;
  onLocationChange: (farmer: Farmer, patch: Partial<PlotLocation>) => void;
  priority: PriorityLevel;
  onPriorityChange: (priority: PriorityLevel) => void;
  priorityReason: string;
  onPriorityReasonChange: (reason: string) => void;
  notifySms: boolean;
  onNotifySmsChange: (notify: boolean) => void;
  /** Mobile numbers typed for the farmers the list has none for, by farmer id. */
  mobiles: TypedMobiles;
  onMobileChange: (farmer: Farmer, value: string) => void;
}

// Purpose, date/time and location (uncontrolled inputs), priority and its reason, the SMS choice and the offline notice.
// A Priority-list preset fills in the priority and reason; the DA can change both.
export function VisitDetailsFields({
  selected,
  preset,
  isSchedule,
  batch = false,
  locations,
  onLocationChange,
  priority,
  onPriorityChange,
  priorityReason,
  onPriorityReasonChange,
  notifySms,
  onNotifySmsChange,
  mobiles,
  onMobileChange,
}: VisitDetailsFieldsProps) {
  const today = todayIso();
  const [date, setDate] = useState(today);
  // The time starts at the current time; for today's date a time already past is flagged (and refused on submit).
  const [time, setTime] = useState(nowHm);
  const pastDate = date !== "" && date < today;
  const pastTime = isPastTimeToday(date, time);
  // Farmers the list has no phone number for: each gets an optional mobile number field.
  const noPhone = selected.filter((f) => !farmerMobile(f));
  const noSms = notifySms ? noPhone.filter((f) => !visitMobile(f, mobiles) || mobileProblem(mobiles[f.id] ?? "")) : [];

  return (
    <>
      {!batch && (
      <>
      <FormField label="Purpose / objective" htmlFor="visit-purpose" required>
        <Input id="visit-purpose" className="h-10" placeholder="Enter the purpose of the visit" required />
      </FormField>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <FormField label="Date" htmlFor="visit-date" required hint={pastDate ? "You cannot select past date for visit" : "Today or later."} hintTone={pastDate ? "error" : "muted"}>
          <DatePicker
            id="visit-date"
            name="date"
            value={date}
            minDate={today}
            clearable={false}
            onChange={setDate}
            className="w-full h-10"
            required
          />
        </FormField>
        <FormField label="Time" htmlFor="visit-time" required hint={pastTime ? "For today, pick the current time or later." : undefined} hintTone={pastTime ? "error" : "muted"}>
          <TimePicker
            id="visit-time"
            name="time"
            value={time}
            onChange={setTime}
            className="w-full h-10"
            required
          />
        </FormField>
        <FormField label="Duration" htmlFor="visit-duration">
          <Select id="visit-duration" className="h-10" defaultValue="45 min">
            {DURATIONS.map((d) => <option key={d}>{d}</option>)}
          </Select>
        </FormField>
      </div>

      </>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <FormField label="Priority" htmlFor="visit-priority">
          <Select id="visit-priority" className="h-10" value={priority} onChange={(e) => onPriorityChange(e.target.value as PriorityLevel)}>
            {PRIORITY_LEVELS.map((p) => <option key={p}>{p}</option>)}
          </Select>
        </FormField>
        <FormField label="Priority reason" htmlFor="visit-priority-reason" className="sm:col-span-2">
          <Input id="visit-priority-reason" className="h-10" placeholder="e.g. Overdue by 4 days" maxLength={140} value={priorityReason} onChange={(e) => onPriorityReasonChange(e.target.value)} />
        </FormField>
      </div>

      {!batch && <PlotLocationFields selected={selected} values={locations} onChange={onLocationChange} />}

      {!batch && noPhone.length > 0 && (
        <div className="flex flex-col gap-3 rounded-lg border border-line p-3">
          <p className="text-[13px] text-ink-soft">
            {noPhone.length === 1 ? (selected.length === 1 ? "This farmer has" : `${noPhone[0].name} has`) : `${noPhone.length} farmers have`} no phone number. Add one to send the SMS; it is optional and is used for this visit only.
          </p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {noPhone.map((f) => {
              const problem = mobileProblem(mobiles[f.id] ?? "");
              return (
                <FormField key={f.id} label={noPhone.length > 1 ? `Mobile number · ${f.name}` : "Mobile number"} htmlFor={`visit-mobile-${f.id}`} hint={problem ?? "Optional"} hintTone={problem ? "error" : "muted"}>
                  <Input id={`visit-mobile-${f.id}`} type="tel" inputMode="tel" className="h-10" placeholder="e.g. +251911234567" maxLength={20} value={mobiles[f.id] ?? ""} onChange={(e) => onMobileChange(f, e.target.value)} />
                </FormField>
              );
            })}
          </div>
        </div>
      )}

      <label className="flex cursor-pointer items-center gap-2.5 text-[14px] text-ink">
        <Checkbox id="visit-notify-sms" checked={notifySms} onChange={(e) => onNotifySmsChange(e.target.checked)} />
        Notify the farmer by SMS
      </label>

      {isSchedule && (!preset || preset.level === "high") ? (
        <Banner tone="error">{preset ? `Flagged for ${preset.reason.toLowerCase()} — high priority, aim to schedule within 48 hours.` : "This farmer is flagged as high priority — aim to schedule within 48 hours."}</Banner>
      ) : (
        <Banner tone="info">The visit is saved to your plan{notifySms && noSms.length < selected.length ? " and the farmer is notified by SMS" : ""}.</Banner>
      )}
      {noSms.length > 0 && (
        <Banner tone="warning" title={noSms.length < selected.length ? `The SMS goes to ${selected.length - noSms.length} of ${selected.length} farmers` : "No SMS is sent"}>
          No phone number for {noSms.map((f) => f.name).join(", ")}. {noSms.length === 1 ? "The visit is" : "Their visits are"} still planned.
        </Banner>
      )}
    </>
  );
}
