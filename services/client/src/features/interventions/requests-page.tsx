import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { HardHat } from "lucide-react";
import { useServices } from "@/app/context";
import type { Assignment } from "@/contracts/dispatch";
import type { IssueUrgency } from "@/contracts/issue";
import { assignmentsQuery } from "@/features/interventions/api";
import { AwaitingBadge } from "@/features/interventions/awaiting-badge";
import { categoryText, interventionStateText } from "@/features/interventions/form-helpers";
import { ErrorState } from "@/shared/components/error-state";
import { PageHeader } from "@/shared/components/page-header";
import { t } from "@/shared/i18n";
import { formatDateTime, timeAgo } from "@/shared/lib/format";
import { Badge } from "@/shared/ui/badge";
import { Card, CardContent } from "@/shared/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/shared/ui/empty";
import { Skeleton } from "@/shared/ui/skeleton";

/** The work in a few words: category and urgency, each "not decided" while it is not. */
function workSummary(work: Assignment["work"]): string {
  const category = work.category ? categoryText(work.category) : t.requests.undecided;
  const urgency = work.urgency
    ? (t.issues.urgency[work.urgency as IssueUrgency] ?? work.urgency)
    : t.requests.undecided;
  return `${category} · ${urgency}`;
}

/**
 * US-07-02, the contractor's side: the requests sent to them, last changed first, those awaiting an answer marked.
 * Each shows only the work (area, category, urgency), never the issue, its report or a resident.
 */
export function RequestsPage() {
  const { dispatch, clock } = useServices();
  const query = useQuery(assignmentsQuery(dispatch));

  return (
    <>
      <PageHeader title={t.requests.title} subtitle={t.requests.subtitle} />
      {query.isPending ? (
        <div className="space-y-3" role="status">
          <span className="sr-only">{t.common.loading}</span>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-20 w-full" />
          ))}
        </div>
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : query.data.items.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <HardHat aria-hidden />
            </EmptyMedia>
            <EmptyTitle>{t.requests.empty}</EmptyTitle>
            <EmptyDescription>{t.requests.emptyHint}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="space-y-3">
          {query.data.items.map((request) => (
            <li key={request.interventionId}>
              <Card className="py-4">
                <CardContent className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <Link
                      to="/requests/$interventionId"
                      params={{ interventionId: request.interventionId }}
                      aria-label={t.requests.open(request.work.areaLabel)}
                      className="font-medium underline-offset-4 hover:underline focus-visible:underline"
                    >
                      {request.work.areaLabel}
                    </Link>
                    <p className="text-muted-foreground text-sm">
                      {workSummary(request.work)} ·{" "}
                      <time dateTime={request.updatedAt} title={formatDateTime(request.updatedAt)}>
                        {t.requests.updated(timeAgo(request.updatedAt, clock.now()))}
                      </time>
                    </p>
                  </div>
                  {request.awaitingResponseTo !== null ? (
                    <AwaitingBadge />
                  ) : (
                    <Badge variant="outline">{interventionStateText(request.state)}</Badge>
                  )}
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
