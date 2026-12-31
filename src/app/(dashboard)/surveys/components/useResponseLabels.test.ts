import { describe, expect, it } from "vitest";
import { collectorKeys } from "./useResponseLabels";

describe("collectorKeys", () => {
  it("matches a collector by DA-ID, portal user or username, ignoring case", () => {
    expect(collectorKeys({ da_id: "DA-2148503265", user: "Diriba.D@iam.internal", email: "diriba@gmail.com" })).toEqual([
      "da-2148503265",
      "diriba.d@iam.internal",
      "diriba@gmail.com",
      "diriba.d",
      "diriba",
    ]);
  });

  it("skips what the DA record does not have", () => {
    expect(collectorKeys({ da_id: "DA-1", user: null, email: null })).toEqual(["da-1"]);
  });
});
