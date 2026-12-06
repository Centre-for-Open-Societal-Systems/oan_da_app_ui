"use client";

import { listFarmers } from "@/features/farmers";
import { RegistryIntakeScreen, type IntakeSubject } from "./RegistryIntakeScreen";

// What is particular to the Livestock Survey: which registry form it is, and that it is about a farmer. The form itself
// (steps, fields, rules, dropdowns), the farmer's records and the save all go through the registry intake form routes:
// see RegistryIntakeScreen.
const FARMER: IntakeSubject = {
  label: "Farmer",
  // The fields of the live form and of the farmer's own register row that hold the Farmer ID and the farmer's name.
  field: "farmer_id",
  nameField: "farmer_name",
  // The farmer in the Farmer Registry (GET /farmers?search_text=, the caller's own area): the Livestock registry sends a
  // form for approval only for a farmer registered there, so the form is not started for one who is not.
  find: async (id) => {
    const { items } = await listFarmers({ searchText: id, pageSize: 5 });
    const farmer = items.find((f) => f.functional_record_id?.toLowerCase() === id.toLowerCase());
    return farmer ? { name: farmer.record_name?.trim() || undefined } : null;
  },
};

export function LivestockSurvey() {
  return (
    <RegistryIntakeScreen
      formName="livestock"
      title="Livestock Survey"
      intro="Find the farmer by Farmer ID, record their animals, health, vaccination, breeding and vital events, and send the form for approval."
      subject={FARMER}
    />
  );
}
