import { describe, expect, it } from "vitest";
import { nameAgentCodes } from "./codeNames";

const lists = {
  educationLevel: [{ code: "DIPLOMA", name: "Diploma" }],
  specialisation: [{ code: "CROP_PRODUCTION", name: "Crop production" }],
};

describe("nameAgentCodes", () => {
  it("names the education tier and the specialisation, and keeps the other fields", () => {
    expect(nameAgentCodes({ daId: "DA-1", educationTier: "DIPLOMA", specialisation: "CROP_PRODUCTION" }, lists)).toEqual({
      daId: "DA-1",
      educationTier: "Diploma",
      specialisation: "Crop production",
    });
  });

  it("leaves a code the lists do not hold, and an empty field, as they are", () => {
    expect(nameAgentCodes({ specialisation: "IRRIGATION", educationTier: null }, lists)).toEqual({ specialisation: "IRRIGATION", educationTier: null });
    expect(nameAgentCodes({ specialisation: "CROP_PRODUCTION" }, { educationLevel: [], specialisation: [] })).toEqual({ specialisation: "CROP_PRODUCTION" });
  });
});
