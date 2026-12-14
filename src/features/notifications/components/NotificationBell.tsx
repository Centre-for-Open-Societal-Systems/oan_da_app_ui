"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { NotificationsPanel, type AppNotification, type NotificationsTab } from "@/components/layout/NotificationsPanel";
import { sharedRead } from "@/lib/sharedRead";
import { useAuthStore } from "@/store/useAuthStore";
import { listNotifications, markAllNotificationsRead, markNotificationRead, notificationRoute } from "../api";

const PAGE_SIZE = 20;
// The badge re-reads the unread count this often while the tab is visible.
const POLL_MS = 60_000;
const COUNT_SHARE_MS = 5_000;

const messageOf = (err: unknown) => (err instanceof Error ? err.message : "Could not load notifications.");

interface ListState {
  /** Which tab (and reload) these rows belong to; a mismatch means a newer list is loading. */
  key: string;
  items: AppNotification[];
  hasMore: boolean;
  error: string | null;
  failed: boolean;
}

const emptySubscribe = () => () => {};

// Header bell: unread badge from the API's meta.unread_count, and the drawer listing the user's notifications. Only the
// API's notifications are shown (no sample rows), so a read state always comes from, and is saved to, the server.
export function NotificationBell() {
  const router = useRouter();
  const mounted = useSyncExternalStore(emptySubscribe, () => true, () => false);
  const hasSession = useAuthStore((s) => !!s.tokens);
  const userId = useAuthStore((s) => s.user?.id ?? "");
  const [isOpen, setIsOpen] = useState(false);
  const [tab, setTab] = useState<NotificationsTab>("all");
  const [unreadCount, setUnreadCount] = useState(0);
  const [reload, setReload] = useState(0);
  const [list, setList] = useState<ListState | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const refreshCount = useCallback(() => {
    // A mount that runs twice (React Strict Mode) or a remount in the same few seconds shares one read.
    sharedRead(`notification-count:${userId}`, COUNT_SHARE_MS, () => listNotifications({ unread: true, limit: 1 }))
      .then((page) => setUnreadCount(page.unreadCount))
      .catch(() => {
        // Keeps the last count; the next poll tries again.
      });
  }, [userId]);

  useEffect(() => {
    if (!hasSession) return;
    refreshCount();
    const timer = setInterval(() => {
      if (!document.hidden) refreshCount();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [hasSession, refreshCount]);

  // First page of the open tab; reopening the drawer or switching tab reloads it.
  const key = `${tab}:${reload}`;
  useEffect(() => {
    if (!isOpen || !hasSession) return;
    let current = true;
    listNotifications({ unread: tab === "unread", limit: PAGE_SIZE })
      .then((page) => {
        if (!current) return;
        setList({ key, items: page.items, hasMore: page.items.length === PAGE_SIZE, error: null, failed: false });
        setUnreadCount(page.unreadCount);
      })
      .catch(() => {
        if (!current) return;
        setList({ key, items: [], hasMore: false, error: "Could not load notifications.", failed: true });
      });
    return () => {
      current = false;
    };
  }, [isOpen, hasSession, tab, key]);

  const ready = !hasSession || list?.key === key;
  const apiUnavailable = !hasSession || (list?.key === key && list.failed);
  const items = ready && list?.key === key && !list.failed ? list.items : [];
  const effectiveUnreadCount = hasSession ? unreadCount : 0;
  const badgeCount = mounted ? effectiveUnreadCount : 0;

  const open = () => {
    setReload((n) => n + 1);
    setIsOpen(true);
  };

  const loadMore = () => {
    if (!list || loadingMore || apiUnavailable) return;
    setLoadingMore(true);
    listNotifications({ unread: tab === "unread", limit: PAGE_SIZE, start: list.items.length })
      .then((page) => {
        setList((prev) =>
          prev && prev.key === key
            ? { ...prev, items: [...prev.items, ...page.items], hasMore: page.items.length === PAGE_SIZE }
            : prev
        );
        setUnreadCount(page.unreadCount);
      })
      .catch((err: unknown) => setList((prev) => (prev ? { ...prev, error: messageOf(err) } : prev)))
      .finally(() => setLoadingMore(false));
  };

  // Shown read straight away; if the call fails, the next count refresh puts the badge right.
  const openNotification = (n: AppNotification) => {
    if (!n.read) {
      setList((prev) => (prev ? { ...prev, items: prev.items.map((x) => (x.id === n.id ? { ...x, read: true } : x)) } : prev));
      setUnreadCount((c) => Math.max(0, c - 1));
      markNotificationRead(n.id).catch(refreshCount);
    }
    if (n.href) {
      setIsOpen(false);
      router.push(notificationRoute(n.href));
    }
  };

  // POST /notifications/read-all saves it on the server, so it holds after signing out and in again.
  const markAllRead = () => {
    if (!hasSession) return;
    setList((prev) => (prev ? { ...prev, items: prev.items.map((n) => ({ ...n, read: true })) } : prev));
    setUnreadCount(0);
    // Not saved: the list is read again, so the drawer shows what the server really holds instead of "all read".
    markAllNotificationsRead().catch(() => {
      setReload((n) => n + 1);
      refreshCount();
    });
  };

  return (
    <>
      <button
        type="button"
        onClick={open}
        aria-label={badgeCount > 0 ? `Notifications — ${badgeCount} unread` : "Notifications"}
        className="relative flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-full border border-zinc-200 bg-white text-slate-600 shadow-sm transition-colors hover:bg-slate-50 hover:text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-green/40 lg:ml-1"
      >
        <svg className="h-4 w-4 sm:h-5 sm:w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
          <path d="M6 8a6 6 0 0112 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 003.4 0" />
        </svg>
        {badgeCount > 0 && (
          <span className="absolute -right-1 -top-1 sm:-right-1.5 sm:-top-1.5 flex h-4 min-w-4 sm:h-5 sm:min-w-5 items-center justify-center rounded-full border-2 border-white bg-red-600 px-0.5 sm:px-1 text-[9px] sm:text-[10px] font-bold leading-none text-white">
            {badgeCount > 9 ? "9+" : badgeCount}
          </span>
        )}
      </button>

      <NotificationsPanel
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        notifications={items}
        unreadCount={effectiveUnreadCount}
        tab={tab}
        onTabChange={setTab}
        loading={!ready}
        error={ready ? (list?.error ?? null) : null}
        hasMore={ready && !apiUnavailable && (list?.hasMore ?? false)}
        loadingMore={loadingMore}
        onLoadMore={loadMore}
        onOpen={openNotification}
        onMarkAllRead={markAllRead}
      />
    </>
  );
}
