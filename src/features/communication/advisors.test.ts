import { describe, expect, it } from "vitest";
import { defaultAdvisorArea } from "./advisors";

const rows = [
  { region: "Oromia", woreda: "Haro Maya" },
  { region: "Amhara", woreda: "Bahir Dar" },
];

describe("defaultAdvisorArea", () => {
  it("opens on the user's own Woreda, by the name the advisors hold", () => {
    expect(defaultAdvisorArea({ region: { name: "Oromia" }, woreda: { name: "haro maya " } }, rows)).toEqual({ key: "woreda", value: "Haro Maya" });
  });

  it("falls back to the Region when /me gives no Woreda or no advisor is listed in it", () => {
    expect(defaultAdvisorArea({ region: { name: "Oromia" }, woreda: null }, rows)).toEqual({ key: "region", value: "Oromia" });
    expect(defaultAdvisorArea({ region: { name: "Amhara" }, woreda: { name: "Gondar" } }, rows)).toEqual({ key: "region", value: "Amhara" });
  });

  it("sets nothing for a user with no area (Admin) or with no advisor in their area", () => {
    expect(defaultAdvisorArea({ region: null, woreda: null }, rows)).toBeNull();
    expect(defaultAdvisorArea({ region: { name: "Tigray" }, woreda: { name: "Adwa" } }, rows)).toBeNull();
  });
});
