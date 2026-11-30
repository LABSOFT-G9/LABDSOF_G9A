import { useQuery } from "@tanstack/react-query";
import { CircleCheck, Info } from "lucide-react";
import { useState } from "react";
import { useServices } from "@/app/context";
import type { Issue } from "@/contracts/issue";
import { AgreementView } from "@/features/interventions/agreement";
import { activeIntervention, issueInterventionsQuery } from "@/features/interventions/api";
import { NewDraft } from "@/features/interventions/contractor-selection";
import { ErrorState } from "@/shared/components/error-state";
import { t } from "@/shared/i18n";
import { timeAgo } from "@/shared/lib/format";
import { Alert, AlertDescription, AlertTitle } from "@/shared/ui/alert";
import { Card, CardContent, CardHeader } from "@/shared/ui/card";
import { Skeleton } from "@/shared/ui/skeleton";

/** The states this card handles; from `scheduling_pending` on, the booking panel (US-08) takes over. */
const AGREEING = ["awaiting_approval", "sent"] as const;

/**
 * US-06 and US-07: the intervention request of a triaged issue, for the building's administrators. With no
 * intervention going, the eligible contractors and the draft form (after a decline, with the contractor's reason);
 * with a request awaiting approval or sent, where the agreement stands and what can be done next.
 */
export function InterventionRequestPanel({ issue }: { issue: Issue }) {
  const { dispatch, clock } = useServices();
  const interventions = useQuery(issueInterventionsQuery(dispatch, issue.issueId));
  const [notice, setNotice] = useState<string | null>(null);
  const active = activeIntervention(interventions.data);
  const latest = interventions.data?.items[0];
  const declined = !active && latest?.state === "declined" ? latest : undefined;
  const declineAnswer = declined?.proposals?.findLast((p) => p.response?.decision === "decline")?.response;

  if (interventions.isPending) {
    return (
      <Card>
        <CardContent>
          <div role="status" className="space-y-2">
            <span className="sr-only">{t.common.loading}</span>
            <Skeleton className="h-6 w-1/3" />
            <Skeleton className="h-16 w-full" />
          </div>
        </CardContent>
      </Card>
    );
  }
  if (active && !(AGREEING as readonly string[]).includes(active.state)) return null;

  return (
    <Card>
      <CardHeader>
        <h2 className="text-base font-semibold">{t.dispatch.title}</h2>
      </CardHeader>
      <CardContent className="space-y-4">
        {notice ? (
          <p role="status" className="flex items-center gap-2 text-sm">
            <CircleCheck className="size-4" aria-hidden />
            {notice}
          </p>
        ) : null}
        {interventions.isError ? (
          <ErrorState error={interventions.error} onRetry={() => void interventions.refetch()} />
        ) : active ? (
          <AgreementView intervention={active} onNotice={setNotice} />
        ) : (
          <>
            {declined ? (
              <Alert role="status">
                <Info aria-hidden />
                <AlertTitle>{t.agreement.declinedTitle}</AlertTitle>
                <AlertDescription>
                  <p>
                    {declined.contractor.displayName}
                    {declineAnswer ? ` · ${timeAgo(declineAnswer.respondedAt, clock.now())}` : null}
                  </p>
                  {declineAnswer?.reasonCode ? (
                    <p>
                      {t.agreement.declinedReason(
                        t.agreement.reasons[declineAnswer.reasonCode] ?? declineAnswer.reasonCode,
                      )}
                    </p>
                  ) : null}
                  {declineAnswer?.note ? <p className="break-words whitespace-pre-wrap">{declineAnswer.note}</p> : null}
                </AlertDescription>
              </Alert>
            ) : null}
            <NewDraft issueId={issue.issueId} onSaved={() => setNotice(t.dispatch.saved)} />
          </>
        )}
      </CardContent>
    </Card>
  );
}
