import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { formatNotificationTime, getNotificationIcon, groupNotifications, type AppNotification } from "./NotificationsPanel";

describe("NotificationsPanel helpers", () => {
  it("maps notification kinds and titles to existing image assets under public/images/notifications", () => {
    const publicDir = join(process.cwd(), "public");
    const samples = [
      { kind: "Approval", title: "Lelise Gudeta KYC approved", expected: "/images/notifications/kyc-approved.svg" },
      { kind: "Payment", title: "Payment of ETB 4,500 released to Chaltu Dinkesa", expected: "/images/notifications/payment.svg" },
      { kind: "Leave", title: "Leave request approved · 01 to 12 Dec 2026", expected: "/images/notifications/leave.svg" },
      { kind: "Warning", title: "Overdue visit: Bako Tibe kebele", expected: "/images/notifications/warning.svg" },
      { kind: "Crop", title: "New crop record submitted — Teff, Gedo", expected: "/images/notifications/crop-record.svg" },
      { kind: "Grievances", title: "Grievance GR-2026-0418 assigned to you", expected: "/images/notifications/grievance.svg" },
      { kind: "Surveys", title: "Survey closes in 2 days", expected: "/images/notifications/survey.svg" },
      { kind: "Training", title: "Training module assigned: Soil health basics", expected: "/images/notifications/training.svg" },
      { kind: "Farmers", title: "12 farmers reassigned to your kebele", expected: "/images/notifications/farmers.svg" },
      { kind: "Performance", title: "Appraisal cycle Q4 2026 started", expected: "/images/notifications/performance.svg" },
      { kind: "Issue", title: "Sync error", expected: "/images/notifications/issue.svg" },
      { kind: "System", title: "General update", expected: "/images/notifications/bell.svg" },
    ];

    for (const s of samples) {
      const icon = getNotificationIcon(s);
      expect(icon).toBe(s.expected);
      expect(existsSync(join(publicDir, icon))).toBe(true);
    }
  });

  it("groups notifications into Today, Yesterday and Earlier and formats their times", () => {
    const now = new Date(2026, 10, 12, 13, 30, 0);
    const at = (d: Date) => d.toISOString();
    const row = (id: string, when: Date): AppNotification => ({ id, kind: "System", title: id, body: null, href: null, read: false, at: at(when) });
    const items = [
      row("today", new Date(2026, 10, 12, 11, 30, 0)),
      row("yesterday", new Date(2026, 10, 11, 16, 10, 0)),
      row("earlier", new Date(2026, 10, 1, 10, 0, 0)),
    ];
    const groups = groupNotifications(items, now);

    expect(groups.map((g) => g.label)).toEqual(["Today", "Yesterday", "Earlier"]);
    expect(formatNotificationTime(items[0].at, "Today", now)).toBe("2 hours ago");
    expect(formatNotificationTime(items[1].at, "Yesterday", now)).toBe("Yesterday, 4:10 PM");
  });
});
