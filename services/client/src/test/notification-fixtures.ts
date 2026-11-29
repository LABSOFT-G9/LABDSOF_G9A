import type { Notification } from "@/contracts/notification";

/** A synthetic notification in the wire shape (`NotificationListResponse.Item`). */
export function notification(overrides: Partial<Notification> = {}): Notification {
  return {
    id: "0199f2a5-0000-7000-8000-000000000001",
    templateKey: "issue.triaged",
    title: "An issue you follow was triaged.",
    link: "/issues/0199f2a1-0000-7000-8000-000000002001",
    priority: "normal",
    params: { issueId: "0199f2a1-0000-7000-8000-000000002001", category: "plumbing", urgency: "high" },
    createdAt: "2026-11-28T10:00:00Z",
    read: false,
    readAt: null,
    ...overrides,
  };
}
