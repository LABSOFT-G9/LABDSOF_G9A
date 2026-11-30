import { createFileRoute } from "@tanstack/react-router";
import { routeData } from "@/app/loaders";
import { assignmentQuery, RequestPage } from "@/features/interventions";

/**
 * Awaited: the page paints complete. An API 404 (not the caller's request, or not sent to them yet) becomes the
 * not-found page, so a request's existence is not revealed.
 */
export const Route = createFileRoute("/_app/requests/$interventionId")({
  loader: async ({ context, params }) => {
    await routeData(
      context.queryClient.ensureQueryData(assignmentQuery(context.services.dispatch, params.interventionId)),
    );
  },
  component: RequestRoute,
});

function RequestRoute() {
  const { interventionId } = Route.useParams();
  return <RequestPage interventionId={interventionId} />;
}
