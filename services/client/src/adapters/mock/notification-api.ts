import type { MockIdentity } from "@/adapters/mock/auth-session";
import type { MockRuntime } from "@/adapters/mock/runtime";
import type { Notification } from "@/contracts/notification";
import type { Clock } from "@/ports/clock";
import type { NotificationApi } from "@/ports/notification-api";
import { ApiError } from "@/shared/lib/errors";

/** A notification as the mock Notification service stores it: with its recipient, which the answer does not carry. */
interface NotificationRecord extends Notification {
  readonly recipientId: string;
}

const userId = (suffix: string) => `0199f2a0-0000-7000-8000-${suffix}`;
const issueId = (suffix: string) => `0199f2a1-0000-7000-8000-${suffix}`;
const interventionId = (suffix: string) => `0199f2a2-0000-7000-8000-${suffix}`;
const notificationId = (suffix: string) => `0199f2a5-0000-7000-8000-${suffix}`;

const RESIDENT_A1 = userId("000000000101");
const ADMINISTRATOR_A = userId("000000000201");
const ADMINISTRATOR_B = userId("000000000202");
const CONTRACTOR = userId("000000000301");

const notFound = () => new ApiError(404, "NOT_FOUND", "Not found.", "mock-correlation-id");

/**
 * Inboxes for the seeded personas, about the seeded issues (`seedIssues`) and interventions (`seedInterventions`), so
 * every link opens a page the recipient may see. Titles are the service's (`TemplateCatalogue`). Resident A1 has more
 * than one page, so "Show more" can be tried. IDs grow with `createdAt`, as the service's UUIDv7 IDs do, so ordering
 * and paging by ID work as they do there.
 */
export function seedNotifications(now: Date): NotificationRecord[] {
  const at = (hours: number) => new Date(now.getTime() - hours * 3_600_000).toISOString();
  const record = (
    recipientId: string,
    hoursAgo: number,
    rest: Pick<Notification, "templateKey" | "title" | "link" | "params"> & Partial<Notification>,
  ): NotificationRecord => ({
    id: "",
    priority: "normal",
    createdAt: at(hoursAgo),
    read: false,
    readAt: null,
    recipientId,
    ...rest,
  });
  const issuePage = (suffix: string) => `/issues/${issueId(suffix)}`;

  const records: NotificationRecord[] = [
    record(RESIDENT_A1, 0.5, {
      templateKey: "booking.confirmed",
      title: "A visit was booked for an issue you follow.",
      link: issuePage("000000002003"),
      params: {
        issueId: issueId("000000002003"),
        interventionId: interventionId("000000000001"),
        windowStart: new Date(now.getTime() + 46 * 3_600_000).toISOString(),
        windowEnd: new Date(now.getTime() + 48 * 3_600_000).toISOString(),
      },
    }),
    record(RESIDENT_A1, 6, {
      templateKey: "issue.triaged",
      title: "An issue you follow was triaged.",
      link: issuePage("000000002001"),
      params: { issueId: issueId("000000002001"), category: "electrical", urgency: "high" },
      priority: "high",
    }),
    record(RESIDENT_A1, 30, {
      templateKey: "issue.triaged",
      title: "An issue you follow was triaged.",
      link: issuePage("000000002003"),
      params: { issueId: issueId("000000002003"), category: "plumbing", urgency: "normal" },
      read: true,
      readAt: at(29),
    }),
    record(ADMINISTRATOR_A, 1, {
      templateKey: "booking.not_recorded",
      title: "A visit could not be booked in the calendar.",
      link: issuePage("000000002006"),
      params: { issueId: issueId("000000002006"), interventionId: interventionId("000000000003") },
      priority: "high",
    }),
    record(ADMINISTRATOR_A, 50, {
      templateKey: "intervention.contractor_responded",
      title: "The contractor responded to the work request.",
      link: issuePage("000000002003"),
      params: {
        issueId: issueId("000000002003"),
        interventionId: interventionId("000000000001"),
        response: "accept",
      },
      read: true,
      readAt: at(49),
    }),
    record(ADMINISTRATOR_B, 2, {
      templateKey: "intervention.completed",
      title: "The contractor reported the work as completed.",
      link: issuePage("000000002004"),
      params: { issueId: issueId("000000002004"), interventionId: interventionId("000000000002") },
    }),
    // Contractor templates have no link until the client has a contractor page (services/notification README).
    record(CONTRACTOR, 3, {
      templateKey: "contractor.request_sent",
      title: "You have a new work request.",
      link: null,
      params: { interventionId: interventionId("000000000002"), areaLabel: "Roof terrace" },
    }),
  ];
  // Older shared summaries for Resident A1, so the inbox has a second page.
  for (let i = 0; i < 20; i += 1) {
    records.push(
      record(RESIDENT_A1, 72 + i * 24, {
        templateKey: "issue.summary_published",
        title: "A shared summary was published for an issue in your building.",
        link: issuePage("000000002002"),
        params: { issueId: issueId("000000002002"), areaLabel: "Garage level -1" },
        read: true,
        readAt: at(71 + i * 24),
      }),
    );
  }
  // Oldest first gets the smallest ID; the hex digits all have the same width, so string order is ID order.
  return records
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((r, index) => ({ ...r, id: notificationId(String(index + 1).padStart(12, "0")) }));
}

/**
 * The Notification service's inbox, in memory, with its rules: the caller sees only their own notifications, newest
 * first and paged by cursor; marking one read keeps the first `readAt`, and another user's ID is `404`, as an unknown
 * one is. With sign-in not mocked there is no persona to filter by, so every synthetic notification is listed.
 */
export function mockNotificationApi(
  identity: MockIdentity,
  runtime: MockRuntime,
  clock: Clock,
  authIsMocked = true,
): NotificationApi {
  let records = seedNotifications(clock.now());

  const mine = () => {
    const sub = identity.current()?.sub;
    // Auth is mocked too: no persona means no session, as the real service would answer 401.
    if (!sub && authIsMocked) throw new ApiError(401, "UNAUTHENTICATED", "Sign in to continue.");
    const visible = authIsMocked ? records.filter((r) => r.recipientId === sub) : records;
    // `ORDER BY id DESC`, as `JdbcInbox` does.
    return [...visible].sort((a, b) => b.id.localeCompare(a.id));
  };
  const answer = ({ recipientId: _recipient, ...rest }: NotificationRecord): Notification => rest;

  return {
    list: ({ before, limit = 20 }) =>
      runtime.call(() => {
        // `id < before`, as `JdbcInbox` does: any cursor only bounds the caller's own rows, one from another inbox too.
        const rest = before ? mine().filter((r) => r.id < before) : mine();
        const page = rest.slice(0, limit);
        const more = rest.length > limit;
        return { items: page.map(answer), nextBefore: more ? (page.at(-1)?.id ?? null) : null };
      }),

    unreadCount: () => runtime.call(() => ({ unread: mine().filter((r) => !r.read).length })),

    markRead: (id) =>
      runtime.call(() => {
        const target = mine().find((r) => r.id === id);
        if (!target) throw notFound();
        if (target.read) return;
        const readAt = clock.now().toISOString();
        records = records.map((r) => (r.id === id ? { ...r, read: true, readAt } : r));
      }),

    markAllRead: () =>
      runtime.call(() => {
        const unread = new Set(
          mine()
            .filter((r) => !r.read)
            .map((r) => r.id),
        );
        const readAt = clock.now().toISOString();
        records = records.map((r) => (unread.has(r.id) ? { ...r, read: true, readAt } : r));
        return { marked: unread.size };
      }),
  };
}
