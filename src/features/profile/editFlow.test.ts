import { describe, expect, it } from "vitest";
import { ROLES } from "@/lib/rbac";
import { editsNeedApproval, NO_APPROVAL_ROLES } from "./editFlow";

describe("editsNeedApproval", () => {
  it("is true for a DA and a Supervisor only", () => {
    expect(ROLES.filter(editsNeedApproval)).toEqual(["DA", "Supervisor"]);
  });

  it("is false for CommsOfficer, SuperAdmin, Admin and Executive", () => {
    expect([...NO_APPROVAL_ROLES].sort()).toEqual(["Admin", "CommsOfficer", "Executive", "SuperAdmin"]);
    for (const role of NO_APPROVAL_ROLES) expect(editsNeedApproval(role)).toBe(false);
  });
});
