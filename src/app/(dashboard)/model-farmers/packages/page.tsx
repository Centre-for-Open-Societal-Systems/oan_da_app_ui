import type { Metadata } from "next";
import { PackagesWorkspace } from "./components/PackagesWorkspace";

export const metadata: Metadata = {
  title: "Packages | OpenAgriNet",
  description: "Create Model Farmer packages and switch them on or off.",
};

export default function PackagesPage() {
  return (
    <div className="flex w-full flex-col gap-4">
      <PackagesWorkspace />
    </div>
  );
}
