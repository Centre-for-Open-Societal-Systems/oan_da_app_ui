"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { AppNotification, NotificationsTab } from "@/components/layout/NotificationsPanel";
import { usePagination } from "@/components/ui/TablePagination";
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  notificationRoute,
} from "@/features/notifications";
import { useAuthStore } from "@/store/useAuthStore";
import { NotificationDetailModal } from "./NotificationDetailModal";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  NotificationSettingsModal,
  type NotificationPreferences,
} from "./NotificationSettingsModal";
import { NotificationsCard } from "./NotificationsCard";
import { NotificationsHeaderCard } from "./NotificationsHeaderCard";
import type { TimeFilter, TypeFilter } from "./NotificationsToolbar";
import { resolveNotificationCategory, timeBucketOf } from "./notificationVisuals";

const PAGE_SIZE = 50;

interface ListState {
  key: string;
  items: AppNotification[];
  /** Unread across all the user's notifications, from the API's meta.unread_count. */
  unreadCount: number;
  failed: boolean;
}

export function NotificationsWorkspace() {
  const router = useRouter();
  const hasSession = useAuthStore((s) => !!s.tokens);
  const [tab, setTab] = useState<NotificationsTab>("all");
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [timeFilter, setTimeFilter] = useState<TimeFilter>("all");
  const [reload, setReload] = useState(0);
  const [list, setList] = useState<ListState | null>(null);
  const [selected, setSelected] = useState<AppNotification | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [preferences, setPreferences] = useState<NotificationPreferences>(DEFAULT_NOTIFICATION_PREFERENCES);

  const key = `all:${reload}`;

  useEffect(() => {
    if (!hasSession) return;
    let current = true;
    listNotifications({ unread: false, limit: PAGE_SIZE })
      .then((page) => {
        if (!current) return;
        setList({ key, items: page.items, unreadCount: page.unreadCount, failed: false });
      })
      .catch(() => {
        if (!current) return;
        setList({ key, items: [], unreadCount: 0, failed: true });
      });
    return () => {
      current = false;
    };
  }, [hasSession, key]);

  // Only the API's notifications (no sample rows), so a read state always comes from, and is saved to, the server.
  const now = new Date();
  const ready = !hasSession || list?.key === key;
  const apiUnavailable = !hasSession || (list?.key === key ? list.failed : false);
  const combinedItems = ready && list?.key === key && !list.failed ? list.items : [];
  const unreadCount = list?.key === key && !list.failed ? list.unreadCount : 0;

  const filteredItems = combinedItems.filter((n) => {
    if (tab === "unread" && n.read) return false;
    if (typeFilter !== "all" && resolveNotificationCategory(n) !== typeFilter) return false;
    if (timeFilter !== "all" && timeBucketOf(n.at, now) !== timeFilter) return false;
    const trimmed = query.trim().toLowerCase();
    if (trimmed) {
      const hay = `${n.title} ${n.body ?? ""} ${resolveNotificationCategory(n)}`.toLowerCase();
      if (!hay.includes(trimmed)) return false;
    }
    return true;
  });

  const { pageRows, paginationProps } = usePagination(filteredItems, 10);

  const markReadLocally = (id: string) => {
    setList((prev) => (prev ? { ...prev, items: prev.items.map((x) => (x.id === id ? { ...x, read: true } : x)), unreadCount: Math.max(0, prev.unreadCount - 1) } : prev));
    markNotificationRead(id).catch(() => setReload((r) => r + 1));
  };

  const handleSelectNotification = (n: AppNotification) => {
    const nextNotification = n.read ? n : { ...n, read: true };
    if (!n.read) {
      markReadLocally(n.id);
    }
    setSelected(nextNotification);
  };

  // POST /notifications/read-all saves it on the server, so it holds after signing out and in again.
  const handleMarkAllRead = () => {
    if (apiUnavailable) return;
    setList((prev) => (prev ? { ...prev, items: prev.items.map((n) => ({ ...n, read: true })), unreadCount: 0 } : prev));
    markAllNotificationsRead().catch(() => setReload((r) => r + 1));
  };

  const resetToFirstPage = () => {
    if (paginationProps.page !== 1) paginationProps.onPageChange(1);
  };

  return (
    <>
      <NotificationsHeaderCard
        unreadCount={unreadCount}
        onMarkAllRead={handleMarkAllRead}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <NotificationsCard
        ready={ready}
        tab={tab}
        onTabChange={(next) => {
          setTab(next);
          resetToFirstPage();
        }}
        unreadCount={unreadCount}
        totalMatchingCount={filteredItems.length}
        pageNotifications={pageRows}
        query={query}
        onQueryChange={(val) => {
          setQuery(val);
          resetToFirstPage();
        }}
        typeFilter={typeFilter}
        onTypeFilterChange={(val) => {
          setTypeFilter(val);
          resetToFirstPage();
        }}
        timeFilter={timeFilter}
        onTimeFilterChange={(val) => {
          setTimeFilter(val);
          resetToFirstPage();
        }}
        page={paginationProps.page}
        pageSize={paginationProps.pageSize}
        onPageChange={paginationProps.onPageChange}
        onPageSizeChange={paginationProps.onPageSizeChange}
        onSelectNotification={handleSelectNotification}
      />

      <NotificationDetailModal
        notification={selected}
        onClose={() => setSelected(null)}
        onNavigate={(href) => router.push(notificationRoute(href))}
      />

      <NotificationSettingsModal
        key={settingsOpen ? "open" : "closed"}
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        preferences={preferences}
        onSave={setPreferences}
      />
    </>
  );
}
