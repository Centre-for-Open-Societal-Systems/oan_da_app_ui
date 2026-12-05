import { describe, expect, it } from "vitest";
import type { TeamTreeNode } from "@/features/agents";
import { userNamesFrom } from "./userNames";

const node = (user: string, full_name: string, reports: TeamTreeNode[] = []) =>
  ({ name: user, user, full_name, da_id: null, designation: null, region: null, zone: null, woreda: null, kebele: null, is_group: false, reports }) as TeamTreeNode;

describe("userNamesFrom", () => {
  it("names a user by portal User, email, username or DA-ID, ignoring case", () => {
    const names = userNamesFrom(
      [{ da_id: "DA-2148503265", user: "Diriba.D@iam.internal", email: "diriba@gmail.com", full_name: "Diriba Dereje" }],
      node("admin@oan.et", "Hana Diriba", [node("sup@oan.et", "Kebede Alemu")]),
    );
    expect(names.get("diriba.d@iam.internal")).toBe("Diriba Dereje");
    expect(names.get("diriba@gmail.com")).toBe("Diriba Dereje");
    expect(names.get("diriba.d")).toBe("Diriba Dereje");
    expect(names.get("da-2148503265")).toBe("Diriba Dereje");
    expect(names.get("sup@oan.et")).toBe("Kebede Alemu");
    expect(names.get("admin")).toBe("Hana Diriba");
  });

  it("names the signed-in user, who made most assignments", () => {
    const names = userNamesFrom([], null, { id: "f1c2-iam-id", name: "Hana Diriba", email: "hana@oan.et" });
    expect(names.get("f1c2-iam-id")).toBe("Hana Diriba");
    expect(names.get("hana@oan.et")).toBe("Hana Diriba");
  });
});
