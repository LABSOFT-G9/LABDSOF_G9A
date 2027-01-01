import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { useServices } from "@/app/context";
import type { IssueState } from "@/contracts/issue";
import { hasBuildingRole, useSession } from "@/features/auth";
import { BookingPanel, InterventionRequestPanel, WorkPanel } from "@/features/interventions";
import { historyQuery, issueQuery } from "@/features/issues/api";
import { ClosurePanel } from "@/features/issues/closure-panel";
import { DuplicatesPanel } from "@/features/issues/duplicates-panel";
import { IssueHistory } from "@/features/issues/issue-history";
import { IssueLocation } from "@/features/issues/issue-location";
import { IssueProgress } from "@/features/issues/issue-progress";
import { IssueStateBadge } from "@/features/issues/issue-state";
import { OwnChoices, PublishSummary, SharedIssuePanel } from "@/features/issues/shared-issue";
import { CriticalCheckBanner, SuggestionPanel } from "@/features/issues/suggestion-panel";
import { TriageForm } from "@/features/issues/triage-form";
import { TriageBadge } from "@/features/issues/triage-status";
import { ErrorState } from "@/shared/components/error-state";
import { PageHeader } from "@/shared/components/page-header";
import { t } from "@/shared/i18n";
import { formatDateTime, timeAgo } from "@/shared/lib/format";
import { Button } from "@/shared/ui/button";
import { Card, CardContent, CardHeader } from "@/shared/ui/card";
import { Skeleton } from "@/shared/ui/skeleton";

/** Manual triage is allowed from these states (technical design §3.1). */
const TRIAGEABLE: readonly IssueState[] = ["received", "in_triage", "triaged"];
/** Before triage, Dispatch has no intervention for the issue, so it is not asked. */
const BEFORE_DISPATCH: readonly IssueState[] = ["received", "in_triage"];
/** An intervention may be prepared for the issue (`IssueState.isDispatchable` in services/issue). */
const DISPATCHABLE: readonly IssueState[] = ["triaged", "in_coordination"];

/**
 * US-02: one issue. Everyone who may see it gets its status, where triage stands and its history (residents: public
 * entries only, as the service decides). The building's administrators also get the triage form while triage may
 * still change. The loader awaited the issue (a 404 became the not-found page); the history loads in place.
 */
export function IssuePage({ issueId }: { issueId: string }) {
  const { issues, clock } = useServices();
  const session = useSession();
  // `dataUpdatedAt` is read so that every answer of the poll re-renders the page, even an identical one (TanStack
  // Query renders only for the fields a component reads, and keeps the same `data` for an unchanged answer). That
  // re-render reads the clock again, which moves "waiting" to "triage pending" once the 2 minutes have passed.
  const { data: issue, dataUpdatedAt } = useSuspenseQuery(issueQuery(issues, issueId));
  const history = useQuery(historyQuery(issues, issueId));
  const isAdministrator = hasBuildingRole(session, issue.buildingId, "administrator");
  const isResident = hasBuildingRole(session, issue.buildingId, "resident");
  const now = clock.now();
  void dataUpdatedAt;

  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-4 -ml-2">
        <Link to="/issues">
          <ArrowLeft aria-hidden />
          {t.issues.backToIssues}
        </Link>
      </Button>
      <PageHeader title={issue.areaLabel} subtitle={issue.buildingName} />

      <div className="grid gap-6 lg:grid-cols-[1fr_minmax(0,22rem)]">
        <div className="space-y-6">
          {issue.criticalCheck ? <CriticalCheckBanner check={issue.criticalCheck} issue={issue} now={now} /> : null}
          <Card>
            <CardContent>
              <dl className="grid gap-3 text-sm sm:grid-cols-[auto_1fr] sm:gap-x-6">
                <dt className="text-muted-foreground">{t.issues.status}</dt>
                <dd className="space-y-2">
                  <IssueStateBadge state={issue.state} />
                  <IssueProgress state={issue.state} className="max-w-xs" />
                </dd>
                <dt className="text-muted-foreground">{t.issues.decision}</dt>
                <dd className="space-y-1">
                  <TriageBadge issue={issue} />
                  <p className="text-muted-foreground">
                    {issue.triage
                      ? `${t.issues.decided} · ${t.issues.decidedAt(timeAgo(issue.triage.decidedAt, now))}`
                      : issue.suggestion
                        ? t.issues.suggestedHint
                        : t.issues.pendingHint}
                  </p>
                  {issue.triage?.reason ? (
                    <p className="break-words whitespace-pre-wrap">
                      <span className="text-muted-foreground">{t.issues.reason}: </span>
                      {issue.triage.reason}
                    </p>
                  ) : null}
                </dd>
                <dt className="text-muted-foreground">{t.issues.reportedAt}</dt>
                <dd>
                  <time dateTime={issue.createdAt}>{formatDateTime(issue.createdAt)}</time>
                </dd>
              </dl>
            </CardContent>
          </Card>

          {isAdministrator && TRIAGEABLE.includes(issue.state) ? (
            <Card>
              <CardContent>
                <TriageForm issue={issue} intro={<SuggestionPanel issue={issue} now={now} />} />
              </CardContent>
            </Card>
          ) : null}

          {isAdministrator ? <DuplicatesPanel issue={issue} /> : null}

          {isAdministrator && DISPATCHABLE.includes(issue.state) ? <InterventionRequestPanel issue={issue} /> : null}

          {isAdministrator && !BEFORE_DISPATCH.includes(issue.state) ? <BookingPanel issueId={issue.issueId} /> : null}
          {isAdministrator && !BEFORE_DISPATCH.includes(issue.state) ? <WorkPanel issueId={issue.issueId} /> : null}
          {isAdministrator ? <ClosurePanel issue={issue} inDispatch={!BEFORE_DISPATCH.includes(issue.state)} /> : null}

          {isAdministrator ? (
            <>
              <Card>
                <CardContent>
                  <PublishSummary issue={issue} />
                </CardContent>
              </Card>
              {issue.summary ? (
                <Card>
                  <CardContent>
                    <OwnChoices issue={issue} canConfirm={isResident} />
                  </CardContent>
                </Card>
              ) : null}
            </>
          ) : issue.summary ? (
            <Card>
              <CardContent>
                <SharedIssuePanel issue={issue} canConfirm={isResident} />
              </CardContent>
            </Card>
          ) : null}
        </div>

        <div className="space-y-6">
          <IssueLocation areaLabel={issue.areaLabel} buildingName={issue.buildingName} />
          <Card>
            <CardHeader>
              <h2 className="text-base font-semibold">{t.issues.history}</h2>
            </CardHeader>
            <CardContent>
              {history.isPending ? (
                <div role="status" className="space-y-2">
                  <span className="sr-only">{t.common.loading}</span>
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                </div>
              ) : history.isError ? (
                <ErrorState error={history.error} onRetry={() => void history.refetch()} />
              ) : (
                <IssueHistory entries={history.data.items} />
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
