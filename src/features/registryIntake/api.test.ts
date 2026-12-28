import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api";
import { describeRegistryIntakeError } from "./api";

describe("describeRegistryIntakeError", () => {
  it("shows the route's message, which says what failed and what to do, with the registry's reason", () => {
    const message = "The Livestock Registry did not accept this step: Breed 'Abergele' belongs to species 'Goat', not 'Sheep'. Please correct it and submit again.";
    const refused = new ApiError(message, 502, { registry_message: "Breed 'Abergele' belongs to species 'Goat', not 'Sheep'." }, "BAD_GATEWAY");
    expect(describeRegistryIntakeError(refused)).toBe(message);
    const down = "The Crop Sown Registry could not be reached, so we could not open this survey form. Please try again in a few minutes.";
    expect(describeRegistryIntakeError(new ApiError(down, 503))).toBe(down);
  });

  it("puts the portal's own words in place of the route's old fixed messages", () => {
    const refused = new ApiError("Registry could not complete the request.", 502, { registry_message: "Breed does not match." }, "BAD_GATEWAY");
    expect(describeRegistryIntakeError(refused)).toBe("The registry did not accept the survey: Breed does not match.");
    expect(describeRegistryIntakeError(new ApiError("Registry could not complete the request.", 502))).toBe("The registry could not complete the request and did not say why. Please try again; if it keeps failing, contact support.");
    expect(describeRegistryIntakeError(new ApiError("Registry access is not there. Contact Admin.", 403))).toBe("You do not have access to this registry. Please contact your administrator.");
    expect(describeRegistryIntakeError(new ApiError("Registry is not configured.", 500))).toBe("This survey is not set up yet. Please contact your administrator.");
    expect(describeRegistryIntakeError(new ApiError("Registry is unavailable. Try again shortly.", 503))).toBe("The registry could not be reached. Please try again in a few minutes.");
  });

  it("tells a signed-out session apart from no access to the registry", () => {
    expect(describeRegistryIntakeError(new ApiError("x", 401))).toBe("Your session has ended. Please sign in again.");
  });
});
