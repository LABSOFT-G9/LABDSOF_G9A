import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Bell } from "lucide-react";
import { useServices } from "@/app/context";
import { unreadCountQuery } from "@/features/notifications/api";
import { t } from "@/shared/i18n";
import { Button } from "@/shared/ui/button";

/**
 * The top bar's way to the inbox, with the unread count. If the Notification service cannot be reached, the bell
 * still opens the inbox, without a count: a notification failure never blocks the rest of the app (US-10).
 */
export function NotificationBell() {
  const { notifications } = useServices();
  const query = useQuery(unreadCountQuery(notifications));
  const unread = query.data?.unread ?? 0;

  return (
    <Button asChild variant="ghost" size="icon" className="relative">
      <Link to="/notifications" aria-label={t.notifications.bell(unread)} activeProps={{ "aria-current": "page" }}>
        <Bell aria-hidden />
        {unread > 0 ? (
          <span
            aria-hidden
            className="bg-foreground text-background absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] leading-none font-semibold"
          >
            {unread > 99 ? "99+" : unread}
          </span>
        ) : null}
      </Link>
    </Button>
  );
}
