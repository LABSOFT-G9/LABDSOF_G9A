import type { MarkedRead, NotificationPage, UnreadCount } from "@/contracts/notification";

/**
 * The caller's in-app inbox in the Notification service (US-10, ADR-007). The only filter is the session's subject:
 * no parameter names a user, so nobody can read another inbox.
 */
export interface NotificationApi {
  /** The caller's notifications, newest first. `before` is the `nextBefore` of the previous page. */
  list(params: { before?: string; limit?: number }, signal?: AbortSignal): Promise<NotificationPage>;

  /** How many of the caller's notifications are unread, for the badge. */
  unreadCount(signal?: AbortSignal): Promise<UnreadCount>;

  /** Marks one notification read. Also fine when it already was. `404` for an unknown ID or another user's. */
  markRead(notificationId: string): Promise<void>;

  /** Marks every unread notification of the caller read. */
  markAllRead(): Promise<MarkedRead>;
}
