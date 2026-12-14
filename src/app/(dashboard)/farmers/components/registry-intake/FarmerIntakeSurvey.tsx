"use client";

import { useMemo } from "react";
import { LAZY_OPTIONS_LIMIT } from "@/components/ui/useLazyOptions";
import { listFarmers, type ApiFarmer } from "@/features/farmers";
import { useAuthStore } from "@/store/useAuthStore";
import { RegistryIntakeScreen, type IntakeSubject } from "./RegistryIntakeScreen";

// The farmer surveys drawn from a registry's own intake form (GET /registry_intake_form?form_name=). Every survey is the
// same screen: the steps, fields, rules and dropdowns come from the form the registry sends, and the save goes through the
// registry intake form routes (see RegistryIntakeScreen). A survey differs only by its form_name and its wording.
// Every form is a new record for the farmer picked; nothing is read back from the registry.

/** The farmer surveys, by their form_name of GET /registry_intake_form. */
export const FARMER_INTAKE_SURVEYS = {
  livestock: {
    title: "Livestock Survey",
    intro: "Pick the farmer, record their animals, health, vaccination, breeding and vital events, and send the form for approval.",
  },
  cropsown: {
    title: "Crop Sown Survey",
    intro: "Pick the farmer, record their crops sown, planning, cultivation, sowing and harvest, and send the form for approval.",
  },
} as const;

export type FarmerIntakeSurveyForm = keyof typeof FARMER_INTAKE_SURVEYS;

// What the Farmer Registry holds that the live form asks for again, by field name of the form: the farmer's Fayda ID.
// A form without such a field is left as it is.
const registryValues = (farmer: ApiFarmer) => ({ fayda_id: farmer.foundational_id });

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
};

/** A farmer survey (Livestock, Crop Sown) on the registry intake form named `form`. */
export function FarmerIntakeSurvey({ form }: { form: FarmerIntakeSurveyForm }) {
  // Who fills the form in is the signed-in user (GET /me): their name and mobile go into the surveyor fields of the live
  // form, still editable. /me does not say who the supervisor is, so those fields stay for the user to fill.
  const user = useAuthStore((s) => s.user);
  const known = useMemo(() => ({ surveyor_name: user?.name, surveyor_mobile_number: user?.mobile }), [user?.name, user?.mobile]);
  const { title, intro } = FARMER_INTAKE_SURVEYS[form];
  return <RegistryIntakeScreen formName={form} title={title} intro={intro} subject={FARMER} known={known} />;
}
