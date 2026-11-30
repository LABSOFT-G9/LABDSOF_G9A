import { z } from "zod";

/*
 * The Notification service's in-app inbox (US-10-01, #91, merged in #163): `GET /notifications`,
 * `GET /notifications/unread-count`, `POST /notifications/{id}/read` and `POST /notifications/read-all`
 * (services/notification README, "API"). The edge serves them under /api/notifications.
 */

/** `low`, `normal` or `high` (the US-10-01 proposal). An unknown value fails the contract instead of guessing. */
export const NotificationPrioritySchema = z.enum(["low", "normal", "high"]);
export type NotificationPriority = z.infer<typeof NotificationPrioritySchema>;

/**
 * One notification of the caller's inbox (`NotificationListResponse.Item`). `title` is the service's own text for
 * `templateKey`; the client renders its own from `templateKey` and `params` when it knows the template, and falls back
 * to `title` when it does not. `link` is a client path, or `null` when the recipient has no page to open.
 */
export const NotificationSchema = z.object({
  id: z.string(),
  templateKey: z.string(),
  title: z.string(),
  link: z.string().nullable(),
  priority: NotificationPrioritySchema,
  /** Only the parameters the template lists, each a UUID, token, one-line label or RFC 3339 time: never free text. */
  params: z.record(z.string(), z.string()),
  createdAt: z.string(),
  read: z.boolean(),
  /** When it was first read; `null` while unread. */
  readAt: z.string().nullable(),
});
export type Notification = z.infer<typeof NotificationSchema>;

/** `200` of `GET /notifications`: newest first. Pass `nextBefore` as `before` for the next page; `null` on the last. */
export const NotificationPageSchema = z.object({
  items: z.array(NotificationSchema),
  nextBefore: z.string().nullable(),
});
export type NotificationPage = z.infer<typeof NotificationPageSchema>;

/** `200` of `GET /notifications/unread-count`. */
export const UnreadCountSchema = z.object({ unread: z.number().int().nonnegative() });
export type UnreadCount = z.infer<typeof UnreadCountSchema>;

/** `200` of `POST /notifications/read-all`: how many were unread and are now read. */
export const MarkedReadSchema = z.object({ marked: z.number().int().nonnegative() });
export type MarkedRead = z.infer<typeof MarkedReadSchema>;

/** `limit` is 1–100 on the service; the client asks for this many per page. */
export const NOTIFICATION_PAGE_SIZE = 20;
