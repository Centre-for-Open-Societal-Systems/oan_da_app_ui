import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api";
import { describeRegistryIntakeError } from "./api";

describe("describeRegistryIntakeError", () => {
  it("shows the registry's own reason for a refusal, which the route sends beside its fixed message", () => {
    const refused = new ApiError("Registry could not complete the request.", 502, { registry_message: "Breed 'Abergele' belongs to species 'Goat', not 'Sheep'." }, "BAD_GATEWAY");
    expect(describeRegistryIntakeError(refused)).toBe("The registry did not accept the form: Breed 'Abergele' belongs to species 'Goat', not 'Sheep'.");
    // A refusal the registry did not explain keeps the route's message.
    expect(describeRegistryIntakeError(new ApiError("Registry could not complete the request.", 502))).toBe("Registry could not complete the request.");
  });

  it("tells no access to the registry apart from a signed-out session", () => {
    expect(describeRegistryIntakeError(new ApiError("Registry access is not there. Contact Admin.", 403))).toBe("You do not have access to this registry. Contact your administrator.");
    expect(describeRegistryIntakeError(new ApiError("x", 401))).toBe("Your session has ended. Please sign in again.");
    expect(describeRegistryIntakeError(new ApiError("Registry is not configured.", 500))).toBe("The registry form is not configured. Contact your administrator.");
    expect(describeRegistryIntakeError(new ApiError("x", 503))).toBe("Registry unavailable, try again.");
  });
});
