import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardCheck, Info } from "lucide-react";
import { useState } from "react";
import { useServices } from "@/app/context";
import type { Assignment, Intervention } from "@/contracts/dispatch";
import { assignmentKeys, interventionKeys, issueInterventionsQuery } from "@/features/interventions/api";
import {
  type CompletionDraft,
  CompletionForm,
  CompletionHistory,
  ReworkForm,
  StartWork,
  WorkNotice,
} from "@/features/interventions/completion";
import { CostSection } from "@/features/interventions/cost";
import { interventionStateText, isWorkState } from "@/features/interventions/form-helpers";
import { t } from "@/shared/i18n";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card, CardContent, CardHeader } from "@/shared/ui/card";
import { Separator } from "@/shared/ui/separator";

function AdministratorWork({ intervention, now }: { intervention: Intervention; now: Date }) {
  const queryClient = useQueryClient();
  const [reportingFor, setReportingFor] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const key = interventionKeys.forIssue(intervention.issueId);
  const target = {
    interventionId: intervention.interventionId,
    version: intervention.version,
    reload: async () => {
      await queryClient.invalidateQueries({ queryKey: key });
      return queryClient
        .getQueryData<{ items: Intervention[] }>(key)
        ?.items.find((i) => i.interventionId === intervention.interventionId)?.version;
    },
    onSend: () => setNotice(null),
    onDone: (message: string) => {
      setReportingFor(false);
      setNotice(message);
    },
  };
  const canReport = intervention.state === "booked" || intervention.state === "in_progress";
  const hint = t.work.stateHints[intervention.state];

  return (
    <div className="space-y-4">
      {notice ? <WorkNotice>{notice}</WorkNotice> : null}
      <div className="space-y-1 text-sm">
        <p className="flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground">{t.work.status}: </span>
          <Badge variant="outline">{interventionStateText(intervention.state)}</Badge>
        </p>
        {hint ? <p className="text-muted-foreground">{hint}</p> : null}
      </div>

      {intervention.state === "completion_reported" ? (
        <p className="text-muted-foreground flex items-center gap-2 text-sm">
          <Info className="size-4 shrink-0" aria-hidden />
          {t.work.closureHint}
        </p>
      ) : null}

      <CompletionHistory completions={intervention.completions} now={now} />

      {intervention.state === "completion_reported" ? (
        <>
          <Separator />
          <ReworkForm target={target} issueId={intervention.issueId} />
        </>
      ) : null}

      {canReport ? (
        reportingFor ? (
          <>
            <Separator />
            <CompletionForm
              target={target}
              scope={{ issueId: intervention.issueId }}
              byAdministrator
              onCancel={() => setReportingFor(false)}
            />
          </>
        ) : (
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setNotice(null);
              setReportingFor(true);
            }}
          >
            <ClipboardCheck aria-hidden />
            {t.work.completeForOpen}
          </Button>
        )
      ) : null}

      <Separator />
      <CostSection
        costs={intervention.costs}
        target={target}
        scope={{ issueId: intervention.issueId }}
        byAdministrator
        canRecord={isWorkState(intervention.state)}
      />
    </div>
  );
}

/**
 * US-09: the work on the issue's intervention, for the building's administrators, once the visit is booked: where it
 * stands, every completion report and why one was sent back. While the work goes on, an administrator can report it
 * done for the contractor, with a reason; once reported, send it back for rework. Validating the work closes the
 * issue, which belongs to Issue: see the closure panel of the issue page.
 */
export function WorkPanel({ issueId }: { issueId: string }) {
  const { dispatch, clock } = useServices();
  const query = useQuery(issueInterventionsQuery(dispatch, issueId));
  const intervention = query.data?.items[0];
  // The booking panel shows the loading and error states of the same query; this card appears once there is work.
  if (!intervention || !isWorkState(intervention.state)) return null;

  return (
    <Card>
      <CardHeader>
        <h2 className="text-base font-semibold">{t.work.title}</h2>
      </CardHeader>
      <CardContent>
        <AdministratorWork intervention={intervention} now={clock.now()} />
      </CardContent>
    </Card>
  );
}

/**
 * US-09: the contractor's side of the work on one request. While the visit is booked they can mark the work started
 * (optional); while it is booked or in progress, report it done. Their earlier reports are listed, with why the
 * administrator sent one back.
 */
export function ContractorWork({ request }: { request: Assignment }) {
  const { clock } = useServices();
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<string | null>(null);
  // Kept here, so what the contractor typed survives the form being mounted again when the state changes.
  const [completionDraft, setCompletionDraft] = useState<CompletionDraft | null>(null);
  const key = assignmentKeys.detail(request.interventionId);
  const target = {
    interventionId: request.interventionId,
    version: request.version,
    reload: async () => {
      await queryClient.invalidateQueries({ queryKey: key });
      return queryClient.getQueryData<Assignment>(key)?.version;
    },
    onSend: () => setNotice(null),
    onDone: setNotice,
  };
  if (!isWorkState(request.state) && request.completions.length === 0) return null;
  const canReport = request.state === "booked" || request.state === "in_progress";
  const hint = t.work.contractorStateHints[request.state];

  return (
    <Card>
      <CardHeader>
        <h2 className="text-base font-semibold">{t.work.title}</h2>
      </CardHeader>
      <CardContent className="space-y-4">
        {notice ? <WorkNotice>{notice}</WorkNotice> : null}
        {hint ? <p className="text-muted-foreground text-sm">{hint}</p> : null}
        {request.state === "booked" ? <StartWork target={target} /> : null}
        <CompletionHistory completions={request.completions} now={clock.now()} />
        {canReport ? (
          <>
            <Separator />
            <CompletionForm
              key={`complete-${request.state}`}
              target={target}
              scope={{ contractor: true }}
              byAdministrator={false}
              savedDraft={completionDraft}
              onDraftChange={setCompletionDraft}
            />
          </>
        ) : null}
        <Separator />
        <CostSection
          costs={request.costs}
          target={target}
          scope={{ contractor: true }}
          byAdministrator={false}
          canRecord={isWorkState(request.state)}
        />
      </CardContent>
    </Card>
  );
}
