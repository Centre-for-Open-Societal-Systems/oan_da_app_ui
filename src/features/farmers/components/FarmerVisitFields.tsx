"use client";

import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import type { Farmer } from "../types";
import { farmerMobile, mobileProblem, type FarmerVisitDetails, type PlotLocation } from "./planVisit";
import { PlotLocationRow } from "./PlotLocationFields";
import { VisitWhenFields } from "./VisitItemFields";

interface FarmerVisitFieldsProps {
  farmer: Farmer;
  details: FarmerVisitDetails;
  onDetailsChange: (farmer: Farmer, patch: Partial<FarmerVisitDetails>) => void;
  location: PlotLocation;
  onLocationChange: (farmer: Farmer, patch: Partial<PlotLocation>) => void;
  /** The mobile number typed for this farmer; asked only when the list has none for them. */
  mobile: string;
  onMobileChange: (farmer: Farmer, value: string) => void;
}

/** The optional mobile number of a farmer the list has none for; used for this visit's SMS only. */
export function FarmerMobileField({ farmer, value, onChange, label = "Mobile number" }: { farmer: Farmer; value: string; onChange: (farmer: Farmer, value: string) => void; label?: string }) {
  const problem = mobileProblem(value);
  return (
    <FormField label={label} htmlFor={`visit-mobile-${farmer.id}`} hint={problem ?? "Optional. No phone number on record; without one no SMS is sent."} hintTone={problem ? "error" : "muted"}>
      <Input id={`visit-mobile-${farmer.id}`} type="tel" inputMode="tel" className="h-10" placeholder="e.g. +251911234567" maxLength={20} value={value} onChange={(e) => onChange(farmer, e.target.value)} />
    </FormField>
  );
}

// Batch: everything that differs from farmer to farmer, on the farmer's own card: date, time, duration, purpose, the
// plot to visit and, for a farmer without a phone number, an optional mobile number. Only the visit type is common.
export function FarmerVisitFields({ farmer, details, onDetailsChange, location, onLocationChange, mobile, onMobileChange }: FarmerVisitFieldsProps) {
  return (
    <>
      <VisitWhenFields idPrefix={`own-${farmer.id}`} value={details} onChange={(patch) => onDetailsChange(farmer, patch)} />
      <PlotLocationRow farmer={farmer} value={location} onChange={onLocationChange} showName={false} />
      {!farmerMobile(farmer) && <FarmerMobileField farmer={farmer} value={mobile} onChange={onMobileChange} />}
    </>
  );
}
