"use client";

import type { ReactNode } from "react";
import type { Farmer } from "../types";
import { FarmerAvatar } from "./FarmerAvatar";
import { registryCode } from "./planVisit";

interface SelectedFarmerCardProps {
  farmer: Farmer;
  /** Absent when the farmer is fixed (Plan visit from the farmer's profile): no Remove button. */
  onRemove?: (farmer: Farmer) => void;
  /** Batch only: this farmer's own visit details (FarmerVisitFields), shown under their name. */
  children?: ReactNode;
}

// A picked farmer. In a batch the farmer's own date, time, duration, purpose and location sit on the card.
export function SelectedFarmerCard({ farmer, onRemove, children }: SelectedFarmerCardProps) {
  return (
    <li className="rounded-lg border border-brand-border bg-brand-mint px-3.5 py-3">
      <div className="flex items-center gap-3">
        <FarmerAvatar name={farmer.name} avatar={farmer.avatar} className="h-9 w-9 bg-white text-[13px]" />
        <div className="min-w-0 flex-1">
          <p className="text-[14.5px] font-semibold text-ink">{farmer.name}</p>
          <p className="mt-0.5 truncate text-[13px] text-slate-600">
            {registryCode(farmer)} · {farmer.kebele} · {farmer.crop} {farmer.landHa} ha · {farmer.livestock} {farmer.livestockHeads} heads
          </p>
        </div>
        {onRemove && (
          <button
            type="button"
            onClick={() => onRemove(farmer)}
            className="h-8 shrink-0 rounded-md border border-brand-green bg-white px-3 text-[13px] font-semibold text-brand-green transition-colors hover:bg-brand-wash"
          >
            Remove
          </button>
        )}
      </div>
      {children && <div className="mt-3 flex flex-col gap-3 rounded-lg border border-line bg-white p-3">{children}</div>}
    </li>
  );
}
