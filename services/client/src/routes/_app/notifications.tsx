import { createFileRoute } from "@tanstack/react-router";
import { inboxQuery, NotificationsPage } from "@/features/notifications";

/** Prefetch, do not await: the page shows its own loading, error and empty states. */
export const Route = createFileRoute("/_app/notifications")({
  loader: ({ context }) => {
    void context.queryClient.prefetchInfiniteQuery(inboxQuery(context.services.notifications));
  },
  component: NotificationsPage,
});
