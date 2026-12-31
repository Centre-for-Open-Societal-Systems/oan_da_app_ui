import { beforeEach, describe, expect, it, vi } from "vitest";

const { downloadAuthFile } = vi.hoisted(() => ({ downloadAuthFile: vi.fn() }));
vi.mock("@/features/auth", () => ({ authRequest: vi.fn(), downloadAuthFile }));

import { downloadAttendanceXlsx } from "./attendance";

beforeEach(() => downloadAuthFile.mockReset());

describe("downloadAttendanceXlsx", () => {
  it("asks the list route for the server's Excel of one user's range, without paging", async () => {
    await downloadAttendanceXlsx({ user: "da1@iam.internal", fromDate: "2026-12-01", toDate: "2026-12-07", daId: "DA-1" });
    const [path, name] = downloadAuthFile.mock.calls[0];
    const url = new URL(path, "http://x");
    expect(url.pathname).toBe("/da-services/attendance-punches");
    expect(Object.fromEntries(url.searchParams)).toEqual({ user: "da1@iam.internal", from_date: "2026-12-01", to_date: "2026-12-07", da_id: "DA-1", export: "xlsx" });
    expect(name).toBe("attendance-2026-12-01-to-2026-12-07.xlsx");
  });
});
