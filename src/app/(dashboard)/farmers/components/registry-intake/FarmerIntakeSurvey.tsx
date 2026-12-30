"use client";

import { useMemo } from "react";
import { LAZY_OPTIONS_LIMIT } from "@/components/ui/useLazyOptions";
import { apiPlotToPlot, fetchFarmerLandDetails, landCoords, listFarmers, resolveFarmerInternalId, type ApiFarmer, type ApiLandRecord } from "@/features/farmers";
import { AREA_NOT_FOUND, areaCodesOf, areaName, loadAreaNames } from "@/features/geo";
import type { EarlierStageRegisters, IntakeLand } from "@/features/registryIntake";
import { useAuthStore } from "@/store/useAuthStore";
import { RegistryIntakeScreen, type IntakeSubject } from "./RegistryIntakeScreen";

// The farmer surveys drawn from a registry's own intake form (GET /registry_intake_form?form_name=). Every survey is the
// same screen: the steps, fields, rules and dropdowns come from the form the registry sends, and the save goes through the
// registry intake form routes (see RegistryIntakeScreen). A survey differs only by its form_name and its wording.
// Every form is a new record for the farmer picked; nothing is read back from the registry.

interface SurveyConfig {
  title: string;
  intro: string;
  earlierStages?: EarlierStageRegisters;
  /** Sections of the registry form the portal does not ask, by section title or id. */
  hiddenSections?: readonly string[];
}

/** The farmer surveys, by their form_name of GET /registry_intake_form. */
export const FARMER_INTAKE_SURVEYS = {
  livestock: {
    title: "Livestock Survey",
    intro: "Pick the farmer, record their animals, health, vaccination, breeding and vital events, and send the form for approval.",
  },
  cropsown: {
    title: "Crop Sown Survey",
    intro: "Pick the farmer, record their crops sown, planning, cultivation, sowing and harvest, and send the form for approval.",
    // Not asked in the portal: the "Crop location" step (map latitude and longitude) of the crop forms.
    hiddenSections: ["Crop location"],
    // The Crop registry's registers of each stage (the table rows of its planning, cultivation and sowing forms, and their
    // cluster tables): a later form's row that says the farmer has an earlier record (oan-earlier-stages), and a cluster
    // of the cultivation form (oan-cluster-plan), are filled from them. These ids are the registry's own (uuid5 of the
    // register), the same as the crop registry portal uses.
    earlierStages: {
      planning: { rows: "0c0343ca-bac1-5c41-ae5d-72476fa21033", cluster: "62098187-a3f7-517a-be6d-b25da981153e" },
      cultivation: { rows: "c9ee1d48-93b5-52d5-a8fc-280266a39c10", cluster: "3392fa94-39fa-5eb7-891d-e593ab973e21" },
      sowing: { rows: "ee41a5f0-a5b6-5a9c-a853-f5c728e4d4b2" },
    },
  },
} as const satisfies Record<string, SurveyConfig>;

export type FarmerIntakeSurveyForm = keyof typeof FARMER_INTAKE_SURVEYS;

// What the Farmer Registry holds that the live form asks for again, by field name of the form: the farmer's Fayda ID
// (foundational_id), which the livestock form calls fayda_id and the crop form fayda_fan_id. A form without such a
// field is left as it is.
const registryValues = (farmer: ApiFarmer) => ({ fayda_id: farmer.foundational_id, fayda_fan_id: farmer.foundational_id });

const text = (value: unknown): string => (value === null || value === undefined ? "" : String(value).trim());
const decimal = (value: unknown): string => {
  const n = Number(text(value));
  return text(value) && Number.isFinite(n) ? String(n) : "";
};

/**
 * What a plot of GET /farmers/{internal_id}/land_details puts into the form's oan-fill "land" columns, by column-key.
 * Region, zone and woreda are the levels above the plot's Kebele in the user's area tree.
 */
const LAND_FILL: Record<string, (land: ApiLandRecord) => string> = {
  land_area: (l) => decimal(l.area_in_hectare),
  ownership_type: (l) => text(l.land_ownership_type),
  soil_fertility_type: (l) => text(l.soil_fertility),
  region: (l) => areaCodesOf(l.land_kebele).region ?? "",
  zone: (l) => areaCodesOf(l.land_kebele).zone ?? "",
  woreda: (l) => areaCodesOf(l.land_kebele).woreda ?? "",
  kebele: (l) => text(l.land_kebele),
  other_kebele: (l) => text((l as ApiLandRecord & { land_other_kebele?: string | null }).land_other_kebele),
  latitude: (l) => (landCoords(l) ? String(landCoords(l)!.lat) : ""),
  longitude: (l) => (landCoords(l) ? String(landCoords(l)!.lng) : ""),
};

/** The land's own id as people know it (BLEN-LAND-1), when the registry sends one; else its record id. */
const landIdOf = (land: ApiLandRecord): string => {
  const own = land as ApiLandRecord & { land_id?: string | null; functional_record_id?: string | null; land_code?: string | null };
  return text(own.land_id) || text(own.functional_record_id) || text(own.land_code) || land.internal_record_id;
};

/**
 * A plot as the land picker offers it, "Land ID BLEN-LAND-1 · Owner · Adi Hageray": its id, ownership and Kebele by
 * name, leaving out what the registry does not hold. Stored by its Land ID (land_id, BLEN-LAND-1); its record id
 * only when the registry sends no Land ID.
 */
function toIntakeLand(land: ApiLandRecord): IntakeLand {
  const plot = apiPlotToPlot(land);
  const kebele = areaName(land.land_kebele);
  const known = landIdOf(land);
  return {
    id: known,
    // An earlier record (a cluster plan) may name the land by its record id instead.
    ...(known !== land.internal_record_id ? { aliases: [land.internal_record_id] } : {}),
    label: [`Land ID ${known}`, plot.tenure !== "—" ? plot.tenure : null, kebele && kebele !== AREA_NOT_FOUND ? kebele : null].filter(Boolean).join(" · "),
    values: Object.fromEntries(Object.entries(LAND_FILL).map(([column, read]) => [column, read(land)])),
  };
}

const FARMER: IntakeSubject = {
  label: "Farmer",
  idLabel: "Farmer ID",
  // The field of the live form that holds the Farmer ID.
  field: "farmer_id",
  // The farmer in the Farmer Registry (GET /farmers?search_text=, the caller's own area): the registry sends a form for
  // approval only for a farmer registered there, so the form is not started for one who is not.
  find: async (id) => {
    const { items } = await listFarmers({ searchText: id, pageSize: 5 });
    const farmer = items.find((f) => f.functional_record_id?.toLowerCase() === id.toLowerCase());
    return farmer ? { name: farmer.record_name?.trim() || undefined, values: registryValues(farmer) } : null;
  },
  // The farmers of the caller's own area, the same list as My Farmers (GET /farmers), searched by name, Farmer ID or phone.
  list: async (search) => {
    const { items } = await listFarmers({ searchText: search, pageSize: LAZY_OPTIONS_LIMIT });
    return items.flatMap((f) =>
      f.functional_record_id
        ? [{ id: f.functional_record_id, name: f.record_name?.trim() || f.functional_record_id, detail: [f.primary_phone_number, f.kebele_name].filter(Boolean).join(" · ") || undefined, values: registryValues(f) }]
        : [],
    );
  },
  // The farmer's Holdings and Plots, the same rows as the profile's Holdings tab, for the form's land picker.
  lands: async (id) => {
    const records = await fetchFarmerLandDetails(await resolveFarmerInternalId(id));
    // The Kebeles by name, and the levels above them, before the plots are named and filled (never throws).
    await loadAreaNames(records.map((r) => r.land_kebele));
    return records.map(toIntakeLand);
  },
};

/** A farmer survey (Livestock, Crop Sown) on the registry intake form named `form`. */
export function FarmerIntakeSurvey({ form }: { form: FarmerIntakeSurveyForm }) {
  // Who fills the form in is the signed-in user (GET /me): their name and mobile go into the surveyor fields of the live
  // form, and their supervisor's (/me user.reports_to) into the supervisor fields, all read-only. A value /me does not
  // give (no mobile, no supervisor) leaves its field empty: these fields come from /me only, never typed.
  const user = useAuthStore((s) => s.user);
  const supervisor = user?.reportsTo;
  const known = useMemo(
    () => ({ surveyor_name: user?.name, surveyor_mobile_number: user?.mobile, supervisor_name: supervisor?.name, supervisor_mobile_number: supervisor?.mobile }),
    [user?.name, user?.mobile, supervisor?.name, supervisor?.mobile],
  );
  const survey: SurveyConfig = FARMER_INTAKE_SURVEYS[form];
  return (
    <RegistryIntakeScreen
      formName={form}
      title={survey.title}
      intro={survey.intro}
      subject={FARMER}
      known={known}
      earlierStages={survey.earlierStages}
      hiddenSections={survey.hiddenSections}
    />
  );
}
