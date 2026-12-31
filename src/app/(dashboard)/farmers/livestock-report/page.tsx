import type { Metadata } from "next";
import { FarmerIntakeSurvey } from "../components/registry-intake/FarmerIntakeSurvey";

export const metadata: Metadata = {
  title: "Livestock Survey | OpenAgriNet",
  description: "Record a farmer's animals, health events, vaccinations, breeding and vital events.",
};

export default function LivestockReportPage() {
  return (
    <div className="flex w-full flex-col gap-4">
      <FarmerIntakeSurvey form="livestock" />
    </div>
  );
}
