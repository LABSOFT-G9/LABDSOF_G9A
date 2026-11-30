import { createFileRoute } from "@tanstack/react-router";
import { assignmentsQuery, RequestsPage } from "@/features/interventions";

/** Prefetch, do not await: the page shows loading, error (with retry) and empty states in place (ADR-011). */
export const Route = createFileRoute("/_app/requests/")({
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(assignmentsQuery(context.services.dispatch));
  },
  component: RequestsPage,
});
