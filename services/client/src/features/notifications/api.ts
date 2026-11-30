import { infiniteQueryOptions, mutationOptions, type QueryClient, queryOptions } from "@tanstack/react-query";
import { NOTIFICATION_PAGE_SIZE } from "@/contracts/notification";
import type { NotificationApi } from "@/ports/notification-api";

/** Key factory: every notification query key starts with "notifications", so one invalidation reaches them all. */
export const notificationKeys = {
  all: ["notifications"] as const,
  inbox: () => [...notificationKeys.all, "inbox"] as const,
  unreadCount: () => [...notificationKeys.all, "unread-count"] as const,
};

/**
 * How often the badge asks again while the app is open. There is no push channel to the browser yet (ADR-007 names
 * the in-app inbox only), so polling is how a new notification shows up without a reload. A proposal to calibrate.
 */
export const UNREAD_POLL_MS = 30_000;

export const inboxQuery = (notifications: NotificationApi) =>
  infiniteQueryOptions({
    queryKey: notificationKeys.inbox(),
    queryFn: ({ pageParam, signal }) =>
      notifications.list({ limit: NOTIFICATION_PAGE_SIZE, ...(pageParam ? { before: pageParam } : {}) }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextBefore ?? undefined,
  });

export const unreadCountQuery = (notifications: NotificationApi) =>
  queryOptions({
    queryKey: notificationKeys.unreadCount(),
    queryFn: ({ signal }) => notifications.unreadCount(signal),
    refetchInterval: UNREAD_POLL_MS,
  });

/** After a change to the read state, the inbox and the badge are fetched again. */
const refreshAll = (queryClient: QueryClient) => queryClient.invalidateQueries({ queryKey: notificationKeys.all });

/** Marks one notification read: from its "Mark as read" button, or when it is opened. */
export const markReadMutation = (notifications: NotificationApi, queryClient: QueryClient) =>
  mutationOptions({
    mutationFn: (notificationId: string) => notifications.markRead(notificationId),
    onSuccess: () => refreshAll(queryClient),
  });

export const markAllReadMutation = (notifications: NotificationApi, queryClient: QueryClient) =>
  mutationOptions({
    mutationFn: () => notifications.markAllRead(),
    onSuccess: () => refreshAll(queryClient),
  });
