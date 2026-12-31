import { describe, expect, it } from "vitest";
import { activityTime, assignmentActivity, type KebeleEventSource } from "./activity";

const k = (assignmentId: string, daId: string, agent: string, kebeleName: string, effectiveDate: string, state: KebeleEventSource["state"] = "Effective"): KebeleEventSource => ({
  assignmentId, daId, agent, kebeleCode: `K-${kebeleName}`, kebeleName, state, effectiveDate,
});

describe("recent assignment activity", () => {
  it("reads postings, transfers, pending ones and farmer assignments, newest first", () => {
    const events = assignmentActivity(
      [
        k("A1", "DA-1", "Hana", "Biftu", "2026-11-20", "Superseded"),
        k("A2", "DA-2", "Bekele Tadesse", "Biftu", "2026-12-04"),
        k("A3", "DA-3", "Abebe Bekele", "Gora", "2026-12-03"),
        k("A4", "DA-4", "Marta", "Kality", "2026-11-30", "Flagged"),
      ],
      [{ id: "FA-1", daId: "DA-3", agent: "Abebe Bekele", farmer: "Aster Mulugeta", assignedAt: "2026-12-02 15:00:00" }],
    );
    expect(events.map((e) => e.text)).toEqual([
      "Biftu Kebele transferred from Hana to Bekele Tadesse",
      "Gora Kebele assigned to Abebe Bekele",
      "Aster Mulugeta assigned to Abebe Bekele",
      "Kality Kebele assignment flagged (out-of-bounds)",
      "Biftu Kebele assigned to Hana",
    ]);
  });

  it("says you on a DA's own page and keeps the latest few", () => {
    const events = assignmentActivity([k("A1", "DA-1", "Hana", "Bako", "2026-12-01")], [{ id: "FA-1", daId: "DA-1", agent: "Hana", farmer: "Lelise", assignedAt: "2026-12-03 09:00:00" }], { selfDaId: "da-1", limit: 1 });
    expect(events.map((e) => e.text)).toEqual(["Lelise assigned to you"]);
  });

  it("dates events like the design", () => {
    const now = new Date(2026, 11, 4, 12, 0);
    expect(activityTime("2026-12-04 10:42:00", now)).toBe("Today · 10:42 AM");
    expect(activityTime("2026-12-03 15:15:00", now)).toBe("Yesterday · 3:15 PM");
    expect(activityTime("2026-11-30 11:20:00", now)).toBe("30 Nov · 11:20 AM");
    expect(activityTime("2026-11-30", now)).toBe("30 Nov");
    expect(activityTime(null, now)).toBe("");
  });
});
