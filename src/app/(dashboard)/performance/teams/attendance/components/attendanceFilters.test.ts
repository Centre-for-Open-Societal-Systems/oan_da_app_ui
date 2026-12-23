import { describe, expect, it } from "vitest";
import { attendanceParams } from "@/features/agents";
import { apiAreaFilters, inAreas, NO_AREA_FILTERS, withKebeleNames, type AreaFilters } from "./attendanceSource";
import type { AttendanceAgent } from "./attendanceData";

const agent = (kebele: string, woreda = "ET041006"): AttendanceAgent => ({
  id: `DA-${kebele}`,
  user: null,
  name: "DA",
  role: "Development Agent",
  kebele,
  initials: "DA",
  phone: "",
  areas: { region: "ET04", zone: "ET0410", woreda, kebele },
});
const pick = (patch: Partial<Record<keyof AreaFilters, string[]>>): AreaFilters => ({
  ...NO_AREA_FILTERS,
  ...Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, new Set(v)])),
});

describe("GET /attendance-punches query", () => {
  it("sends every filter it is given and leaves out empty ones", () => {
    const q = attendanceParams({ user: "u@iam", fromDate: "2026-12-01", toDate: "2026-12-07", daId: "DA-1", region: "ET04", zone: "", woreda: "ET041006", kebele: "ET04100612", start: 0 });
    expect(Object.fromEntries(q)).toEqual({
      user: "u@iam",
      from_date: "2026-12-01",
      to_date: "2026-12-07",
      da_id: "DA-1",
      region: "ET04",
      woreda: "ET041006",
      kebele: "ET04100612",
      limit: "500",
      start: "0",
    });
    expect(attendanceParams({ user: "u@iam", limit: 50 }).toString()).toBe("user=u%40iam&limit=50");
  });
});

describe("area filters", () => {
  it("keeps the DAs posted in every picked area", () => {
    expect(inAreas(agent("ET04100612"), NO_AREA_FILTERS)).toBe(true);
    expect(inAreas(agent("ET04100612"), pick({ kebele: ["ET04100612", "ET04100613"] }))).toBe(true);
    expect(inAreas(agent("ET04100699"), pick({ kebele: ["ET04100612"] }))).toBe(false);
    expect(inAreas(agent("ET04100612", "ET041099"), pick({ woreda: ["ET041006"] }))).toBe(false);
  });

  it("sends a level to the API only when one area of it is picked", () => {
    expect(apiAreaFilters(pick({ region: ["ET04"], kebele: ["ET04100612", "ET04100613"] }))).toEqual({ region: "ET04" });
    expect(apiAreaFilters(NO_AREA_FILTERS)).toEqual({});
  });
});

describe("Kebele names", () => {
  const names = { "10607101003": "Asmelash", "10607101099": "Data Not Found" };

  it("names a Kebele the API sent as a code", () => {
    expect(withKebeleNames([agent("10607101003")], names)[0].kebele).toBe("Asmelash");
    expect(withKebeleNames([agent("10607101099")], names)[0].kebele).toBe("Data Not Found");
  });

  it("keeps the name the API sent, and the code until its name is read", () => {
    const named: AttendanceAgent = { ...agent("10607101003"), kebele: "From API", areaNames: { region: null, zone: null, woreda: null, kebele: "From API" } };
    expect(withKebeleNames([named], names)[0].kebele).toBe("From API");
    expect(withKebeleNames([agent("10607101003")], {})[0].kebele).toBe("10607101003");
  });

  it("names a Kebele whose name from the API is only its code", () => {
    const coded: AttendanceAgent = { ...agent("10607101003"), areaNames: { region: null, zone: null, woreda: null, kebele: "10607101003" } };
    expect(withKebeleNames([coded], names)[0].kebele).toBe("Asmelash");
  });

  it("leaves the area codes the filters use as they are", () => {
    expect(withKebeleNames([agent("10607101003")], names)[0].areas?.kebele).toBe("10607101003");
  });
});
