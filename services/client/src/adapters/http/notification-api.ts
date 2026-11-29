import type { HttpClient } from "@/adapters/http/client";
import { MarkedReadSchema, NotificationPageSchema, UnreadCountSchema } from "@/contracts/notification";
import type { NotificationApi } from "@/ports/notification-api";

/** The edge prefix is stripped, and the service's own paths start with /notifications. */
const BASE = "/api/notifications/notifications";

/** The Notification service behind the edge prefix /api/notifications (services/notification README). */
export function httpNotificationApi(http: HttpClient): NotificationApi {
  return {
    list: ({ before, limit }, signal) => {
      const query = new URLSearchParams();
      if (limit !== undefined) query.set("limit", String(limit));
      if (before) query.set("before", before);
      const search = query.toString();
      return http.get(search ? `${BASE}?${search}` : BASE, NotificationPageSchema, signal);
    },
    unreadCount: (signal) => http.get(`${BASE}/unread-count`, UnreadCountSchema, signal),
    // `204`, so there is no body to parse.
    markRead: async (notificationId) => {
      await http.request("POST", `${BASE}/${encodeURIComponent(notificationId)}/read`);
    },
    markAllRead: () => http.request("POST", `${BASE}/read-all`, { schema: MarkedReadSchema }),
  };
}
