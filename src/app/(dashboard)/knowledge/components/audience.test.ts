import { describe, expect, it } from "vitest";
import { audienceScopes, initialAudience } from "./AudienceFields";

const at = (code: string, name = "") => ({ code, name });
const empty = { region: "", zone: "", woreda: "", woredas: [], kebeles: [] };

describe("initialAudience", () => {
  it("fixes the levels /me gives and leaves the rest to pick", () => {
    expect(initialAudience({ region: at("ET01"), zone: at("ET0101"), woreda: at("ET010108") })).toEqual({ ...empty, region: "ET01", zone: "ET0101", woreda: "ET010108" });
    expect(initialAudience({ region: at("ET01"), zone: at("ET0101") })).toEqual({ ...empty, region: "ET01", zone: "ET0101" });
  });
  it("leaves everything free when /me gives nothing", () => {
    expect(initialAudience({})).toEqual(empty);
  });
  it("starts an edit from the saved scopes, except the levels /me fixes", () => {
    expect(initialAudience({}, [{ region: "ET03", zone: "ET0304", woreda: "ET030403" }])).toEqual({ ...empty, region: "ET03", zone: "ET0304", woredas: ["ET030403"] });
    expect(initialAudience({ region: at("ET01") }, [{ region: "ET03", zone: "ET0304", woreda: "W1" }])).toEqual({ ...empty, region: "ET01", zone: "ET0304", woredas: ["W1"] });
  });
});

describe("audienceScopes", () => {
  it("writes one row per kebele of the one Woreda", () => {
    expect(audienceScopes({ ...empty, region: "ET01", zone: "ET0101", woreda: "ET010108", kebeles: ["K1", "K2"] })).toEqual([
      { region: "ET01", zone: "ET0101", woreda: "ET010108", kebele: "K1" },
      { region: "ET01", zone: "ET0101", woreda: "ET010108", kebele: "K2" },
    ]);
    expect(audienceScopes({ ...empty, region: "ET01", zone: "ET0101", woredas: ["W1"], kebeles: ["K1"] })).toEqual([
      { region: "ET01", zone: "ET0101", woreda: "W1", kebele: "K1" },
    ]);
  });
  it("writes one row per woreda picked", () => {
    expect(audienceScopes({ ...empty, region: "ET01", zone: "ET0101", woredas: ["W1", "W2"] })).toEqual([
      { region: "ET01", zone: "ET0101", woreda: "W1" },
      { region: "ET01", zone: "ET0101", woreda: "W2" },
    ]);
  });
  it("writes the narrowest level picked, or nothing for everyone", () => {
    expect(audienceScopes({ ...empty, region: "ET01", zone: "ET0101", woreda: "ET010108" })).toEqual([{ region: "ET01", zone: "ET0101", woreda: "ET010108" }]);
    expect(audienceScopes({ ...empty, region: "ET01", zone: "ET0101" })).toEqual([{ region: "ET01", zone: "ET0101" }]);
    expect(audienceScopes(empty)).toEqual([]);
  });
});
