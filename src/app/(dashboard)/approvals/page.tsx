import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/ui/PageHeader";
import { ApprovalsWorkspace } from "./components/ApprovalsWorkspace";

export const metadata: Metadata = {
  title: "Approvals | OpenAgriNet",
  description: "Verify DA profile changes and Kebele assignments waiting for approval.",
};

export default function ApprovalsPage() {
  return (
    <div className="flex w-full flex-col gap-4">
      <PageHeader
        title="Approvals"
        description="DA profile changes → verify → approve → sent to the DA Registry · Kebele assignments → approve or reject in the workflow"
      />
      {/* useSearchParams (the request a notification opens) needs a Suspense boundary for static rendering */}
      <Suspense fallback={null}>
        <ApprovalsWorkspace />
      </Suspense>
    </div>
  );
}
