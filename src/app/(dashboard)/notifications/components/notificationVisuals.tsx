import {
  formatNotificationTime,
  getNotificationIcon,
  type AppNotification,
} from "@/components/layout/NotificationsPanel";
import type { PillTone } from "@/components/ui/Pill";

export type NotificationCategory =
  | "KYC"
  | "Payments"
  | "Leave"
  | "Visits"
  | "Crop records"
  | "Grievances"
  | "Surveys"
  | "Training"
  | "Farmers"
  | "Performance"
  | "Knowledge"
  | "Emergency"
  | "Weather"
  | "Informational"
  | "Broadcast";

export type NotificationTimeBucket =
  | "Today"
  | "Yesterday"
  | "Earlier this week"
  | "Last week"
  | "Earlier";

export const NOTIFICATION_CATEGORIES: NotificationCategory[] = [
  "KYC",
  "Payments",
  "Leave",
  "Visits",
  "Crop records",
  "Grievances",
  "Surveys",
  "Training",
  "Farmers",
  "Performance",
  "Knowledge",
  "Emergency",
  "Weather",
  "Informational",
  "Broadcast",
];

export const CATEGORY_TONE: Record<NotificationCategory, PillTone> = {
  KYC: "green",
  Payments: "blue",
  Leave: "amber",
  Visits: "amber",
  "Crop records": "green",
  Grievances: "red",
  Surveys: "blue",
  Training: "slate",
  Farmers: "green",
  Performance: "blue",
  Knowledge: "green",
  Emergency: "red",
  Weather: "blue",
  Informational: "slate",
  Broadcast: "purple",
};

const BROADCAST_SOURCES: NotificationCategory[] = ["Knowledge", "Emergency", "Weather", "Informational"];

export function resolveNotificationCategory(n: Pick<AppNotification, "kind" | "title" | "source">): NotificationCategory {
  const title = n.title;
  // A Broadcast is tagged with the signal source its sender chose; one sent without a source stays "Broadcast".
  if (n.kind === "Broadcast") return BROADCAST_SOURCES.find((s) => s === n.source) ?? "Broadcast";
  if (/kyc/i.test(title) || n.kind === "Approval" || n.kind === "Onboarding") return "KYC";
  if (/payment|etb|subsidy|released/i.test(title) || n.kind === "Payment" || n.kind === "Sync") return "Payments";
  if (/leave/i.test(title) || n.kind === "Leave") return "Leave";
  if (/crop|yield/i.test(title) || n.kind === "Crop") return "Crop records";
  if (/grievance/i.test(title) || n.kind === "Grievance" || n.kind === "Issue") return "Grievances";
  if (/survey/i.test(title) || n.kind === "Task") return "Surveys";
  if (/training/i.test(title) || n.kind === "Training") return "Training";
  if (/farmer|reassigned/i.test(title) || n.kind === "Assignment" || n.kind === "Farmers") return "Farmers";
  if (/appraisal|performance/i.test(title) || n.kind === "Performance") return "Performance";
  if ((NOTIFICATION_CATEGORIES as string[]).includes(n.kind)) {
    return n.kind as NotificationCategory;
  }
  return "Visits";
}

export function getNotificationVisual(n: Pick<AppNotification, "kind" | "title" | "source">) {
  const category = resolveNotificationCategory(n);
  return {
    category,
    tone: CATEGORY_TONE[category],
    iconSrc: getNotificationIcon(n),
  };
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const DAY = 86_400_000;

export function timeBucketOf(at: string, now = new Date()): NotificationTimeBucket {
  const diffDays = Math.round((startOfDay(now) - startOfDay(new Date(at))) / DAY);
  if (diffDays <= 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (diffDays <= 5) return "Earlier this week";
  if (diffDays <= 14) return "Last week";
  return "Earlier";
}

export function groupNotificationsByBucket(
  items: AppNotification[],
  now = new Date()
): { label: NotificationTimeBucket; items: AppNotification[] }[] {
  const order: NotificationTimeBucket[] = ["Today", "Yesterday", "Earlier this week", "Last week", "Earlier"];
  return order
    .map((label) => ({ label, items: items.filter((n) => timeBucketOf(n.at, now) === label) }))
    .filter((g) => g.items.length > 0);
}

export function formatBucketTimestamp(at: string, bucket: NotificationTimeBucket, now = new Date()): string {
  if (bucket === "Today") return formatNotificationTime(at, "Today", now);
  if (bucket === "Yesterday") return formatNotificationTime(at, "Yesterday", now);
  const d = new Date(at);
  const weekday = d.toLocaleDateString("en-US", { weekday: "short" });
  const datePart = d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  const clock = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return `${weekday}, ${datePart}, ${clock}`;
}
