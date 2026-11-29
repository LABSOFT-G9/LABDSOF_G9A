import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Bell, CheckCheck, CircleAlert, CircleCheck, Dot, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useServices } from "@/app/context";
import type { Notification } from "@/contracts/notification";
import { inboxQuery, markAllReadMutation, markReadMutation, unreadCountQuery } from "@/features/notifications/api";
import { notificationDetails, notificationTarget, notificationText } from "@/features/notifications/notification-text";
import { ErrorState } from "@/shared/components/error-state";
import { PageHeader } from "@/shared/components/page-header";
import { t } from "@/shared/i18n";
import { formatDateTime, timeAgo } from "@/shared/lib/format";
import { cn } from "@/shared/lib/utils";
import { Alert, AlertDescription } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card, CardContent } from "@/shared/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/shared/ui/empty";
import { Skeleton } from "@/shared/ui/skeleton";

function NotificationItem({
  notification,
  now,
  onMarkRead,
  marking,
}: {
  notification: Notification;
  now: Date;
  onMarkRead: (id: string) => void;
  marking: boolean;
}) {
  const text = notificationText(notification);
  const target = notificationTarget(notification.link);
  const details = notificationDetails(notification);
  const unread = !notification.read;
  // Opening an unread notification also marks it read; the page it opens authorises the user itself.
  const open = () => {
    if (unread) onMarkRead(notification.id);
  };

  return (
    <Card className={cn("py-4", unread && "border-foreground/40")}>
      <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <p className={cn("flex items-start gap-1", unread ? "font-semibold" : "font-normal")}>
            {unread ? <Dot className="-ml-2 size-6 shrink-0" aria-hidden /> : null}
            {target ? (
              <Link
                to={target.to}
                params={target.params}
                onClick={open}
                className="underline-offset-4 hover:underline focus-visible:underline"
              >
                {text}
              </Link>
            ) : (
              <span>{text}</span>
            )}
          </p>
          {details.length > 0 ? (
            <dl className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-sm">
              {details.map((detail) => (
                <div key={detail.label} className="flex gap-1">
                  <dt>{detail.label}:</dt>
                  <dd className="text-foreground">{detail.value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          <p className="text-muted-foreground flex flex-wrap items-center gap-2 text-sm">
            <time dateTime={notification.createdAt} title={formatDateTime(notification.createdAt)}>
              {timeAgo(notification.createdAt, now)}
            </time>
            {unread ? <Badge variant="outline">{t.notifications.unread}</Badge> : null}
            {notification.priority === "high" ? (
              <Badge variant="outline">
                <CircleAlert aria-hidden />
                {t.notifications.important}
              </Badge>
            ) : null}
          </p>
        </div>
        {unread ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="shrink-0 self-start"
            disabled={marking}
            onClick={() => onMarkRead(notification.id)}
            aria-label={`${t.notifications.markRead}: ${text}`}
          >
            <CircleCheck aria-hidden />
            {t.notifications.markRead}
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}

/**
 * US-10-02: the signed-in user's own notifications, newest first, with what changed and a link to the page it is
 * about. Only the recipient sees them: the service filters by the session, never by a parameter.
 */
export function NotificationsPage() {
  const { notifications, clock } = useServices();
  const queryClient = useQueryClient();
  const query = useInfiniteQuery(inboxQuery(notifications));
  const unread = useQuery(unreadCountQuery(notifications));
  const markRead = useMutation(markReadMutation(notifications, queryClient));
  const markAll = useMutation(markAllReadMutation(notifications, queryClient));
  const [announcement, setAnnouncement] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  // After "Show more", the first new notification takes the focus: the button may be gone on the last page.
  const focusAfterMore = useRef<number | null>(null);
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  const hasUnread = (unread.data?.unread ?? 0) > 0 || items.some((n) => !n.read);
  const now = clock.now();

  useEffect(() => {
    const index = focusAfterMore.current;
    const item = index === null ? null : listRef.current?.children[index];
    if (item instanceof HTMLElement) {
      focusAfterMore.current = null;
      item.focus();
    }
  }, [items.length]);

  async function showMore() {
    focusAfterMore.current = items.length;
    const result = await query.fetchNextPage();
    if (result.isError) focusAfterMore.current = null;
  }

  const markAllButton = hasUnread ? (
    <Button
      type="button"
      variant="outline"
      disabled={markAll.isPending}
      onClick={() => {
        setAnnouncement(null);
        markAll.mutate(undefined, {
          onSuccess: ({ marked }) => setAnnouncement(t.notifications.markedAllRead(marked)),
        });
      }}
    >
      <CheckCheck aria-hidden />
      {markAll.isPending ? t.notifications.markingAllRead : t.notifications.markAllRead}
    </Button>
  ) : null;

  return (
    <>
      <PageHeader title={t.notifications.title} subtitle={t.notifications.subtitle} actions={markAllButton} />

      <p role="status" className="mb-4 text-sm empty:hidden">
        {announcement}
      </p>
      {markRead.isError || markAll.isError ? (
        <Alert variant="destructive" className="mb-4">
          <TriangleAlert aria-hidden />
          <AlertDescription>{t.notifications.markFailed}</AlertDescription>
        </Alert>
      ) : null}

      {query.isPending ? (
        <div className="space-y-3" role="status">
          <span className="sr-only">{t.common.loading}</span>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-20 w-full" />
          ))}
        </div>
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : items.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Bell aria-hidden />
            </EmptyMedia>
            <EmptyTitle>{t.notifications.empty}</EmptyTitle>
            <EmptyDescription>{t.notifications.emptyHint}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          <ul ref={listRef} className="space-y-3" aria-label={t.notifications.title}>
            {items.map((notification) => (
              <li
                key={notification.id}
                tabIndex={-1}
                className="focus-visible:ring-ring/50 rounded-xl outline-none focus-visible:ring-[3px]"
              >
                <NotificationItem
                  notification={notification}
                  now={now}
                  marking={markRead.isPending && markRead.variables === notification.id}
                  onMarkRead={(id) => markRead.mutate(id)}
                />
              </li>
            ))}
          </ul>
          {query.hasNextPage ? (
            <Button
              variant="outline"
              className="mt-4"
              disabled={query.isFetchingNextPage}
              onClick={() => void showMore()}
            >
              {query.isFetchingNextPage ? t.notifications.loadingMore : t.notifications.showMore}
            </Button>
          ) : null}
        </>
      )}
    </>
  );
}
