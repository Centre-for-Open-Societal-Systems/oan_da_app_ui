"use client";

import { useMemo } from "react";
import { LAZY_OPTIONS_LIMIT } from "@/components/ui/useLazyOptions";
import { listFarmers } from "@/features/farmers";
import { useAuthStore } from "@/store/useAuthStore";
import { RegistryIntakeScreen, type IntakeSubject } from "./RegistryIntakeScreen";

// What is particular to the Livestock Survey: which registry form it is, and that it is about a farmer. The form itself
// (steps, fields, rules, dropdowns) and the save go through the registry intake form routes: see RegistryIntakeScreen.
// Every form is a new record for the farmer picked; nothing is read back from the Livestock registry.
const FARMER: IntakeSubject = {
  label: "Farmer",
  // The field of the live form that holds the Farmer ID.
  field: "farmer_id",
  // The farmer in the Farmer Registry (GET /farmers?search_text=, the caller's own area): the Livestock registry sends a
  // form for approval only for a farmer registered there, so the form is not started for one who is not.
  find: async (id) => {
    const { items } = await listFarmers({ searchText: id, pageSize: 5 });
    const farmer = items.find((f) => f.functional_record_id?.toLowerCase() === id.toLowerCase());
    return farmer ? { name: farmer.record_name?.trim() || undefined } : null;
  },
  // The farmers of the caller's own area, the same list as My Farmers (GET /farmers), searched by name, Farmer ID or phone.
  list: async (search) => {
    const { items } = await listFarmers({ searchText: search, pageSize: LAZY_OPTIONS_LIMIT });
    return items.flatMap((f) =>
      f.functional_record_id
        ? [{ id: f.functional_record_id, name: f.record_name?.trim() || f.functional_record_id, detail: [f.primary_phone_number, f.kebele_name].filter(Boolean).join(" · ") || undefined }]
        : [],
    );
  },
};

export function LivestockSurvey() {
  // Who fills the form in is the signed-in user (GET /me): their name and mobile go into the surveyor fields of the live
  // form, still editable. /me does not say who the supervisor is, so those two fields stay for the user to fill.
  const user = useAuthStore((s) => s.user);
  const known = useMemo(() => ({ surveyor_name: user?.name, surveyor_mobile_number: user?.mobile }), [user?.name, user?.mobile]);
  return (
    <RegistryIntakeScreen
      formName="livestock"
      title="Livestock Survey"
      intro="Pick the farmer, record their animals, health, vaccination, breeding and vital events, and send the form for approval."
      subject={FARMER}
      known={known}
    />
  );
}
