import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CircleCheck, Link2, Link2Off, RefreshCw, TriangleAlert } from "lucide-react";
import { type FormEvent, useId, useRef, useState } from "react";
import { useServices } from "@/app/context";
import {
  type Association,
  type AssociationAction,
  CLOSURE_REASON_MAX,
  closureReasonViolation,
  codePointLength,
  type DuplicateCandidate,
  type DuplicateReview,
  FieldViolationsSchema,
  type Issue,
} from "@/contracts/issue";
import { associationMutation, duplicatesQuery, issueKeys } from "@/features/issues/api";
import { IssueStateBadge } from "@/features/issues/issue-state";
import { ErrorState } from "@/shared/components/error-state";
import { SubmitButton } from "@/shared/components/submit-button";
import { t } from "@/shared/i18n";
import { isApiError } from "@/shared/lib/errors";
import { formatDateTime } from "@/shared/lib/format";
import { randomId } from "@/shared/lib/id";
import { Alert, AlertDescription, AlertTitle } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card, CardContent, CardHeader } from "@/shared/ui/card";
import { Label } from "@/shared/ui/label";
import { Skeleton } from "@/shared/ui/skeleton";
import { Textarea } from "@/shared/ui/textarea";

const reasonMessage = (reason: string) => t.duplicates.errors.reason[reason] ?? t.duplicates.errors.unknown;

function serverReasonError(error: unknown): string | null {
  if (!isApiError(error, 400)) return null;
  const violations = FieldViolationsSchema.safeParse(error.extensions["errors"]);
  const mine = violations.data?.find(({ field }) => field === "reason");
  return mine ? reasonMessage(mine.reason) : null;
}

/** What a decision is about: the pair, at the versions the administrator was shown. */
interface Decision {
  readonly action: AssociationAction;
  readonly otherIssueId: string;
  readonly version: number;
  readonly otherVersion: number;
}

/**
 * One decision, with its reason. It is sent with both issues' versions as they were when the form was opened: a change
 * made to either meanwhile is refused (`409`), and the administrator reloads and looks at the pair again.
 */
function DecisionForm({
  issueId,
  decision,
  onClose,
  onDone,
}: {
  issueId: string;
  decision: Decision;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { issues } = useServices();
  const queryClient = useQueryClient();
  const mutation = useMutation(associationMutation(issues, queryClient, issueId));
  const id = useId();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const idempotencyKey = useRef<string | null>(null);
  const texts = t.duplicates.actions[decision.action];

  function showError(message: string) {
    setError(message);
    document.getElementById(`${id}-reason`)?.focus();
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const violation = closureReasonViolation(reason, true);
    if (violation) return showError(reasonMessage(violation));
    setError(null);
    idempotencyKey.current ??= randomId();
    mutation.mutate(
      {
        version: decision.version,
        association: {
          otherIssueId: decision.otherIssueId,
          otherVersion: decision.otherVersion,
          action: decision.action,
          reason: reason.trim(),
        },
        idempotencyKey: idempotencyKey.current,
      },
      {
        onSuccess: () => onDone(texts.done),
        onError: (failure) => {
          const message = serverReasonError(failure);
          if (message) showError(message);
        },
      },
    );
  }

  const failure = mutation.isError && !serverReasonError(mutation.error) ? mutation.error : null;
  const conflict = isApiError(failure, 409) ? failure : null;

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4 border-t pt-4" aria-labelledby={`${id}-title`}>
      <div className="space-y-1">
        <h4 id={`${id}-title`} className="text-sm font-semibold">
          {texts.title}
        </h4>
        <p className="text-muted-foreground text-sm">{texts.intro}</p>
      </div>
      <fieldset disabled={mutation.isPending} className="space-y-2">
        <Label htmlFor={`${id}-reason`}>{t.duplicates.reasonLabel}</Label>
        <Textarea
          id={`${id}-reason`}
          value={reason}
          onChange={(event) => {
            idempotencyKey.current = null;
            if (!conflict) mutation.reset();
            setReason(event.target.value);
          }}
          aria-invalid={error ? true : undefined}
          aria-describedby={[`${id}-hint`, `${id}-count`, error ? `${id}-error` : null].filter(Boolean).join(" ")}
        />
        <p id={`${id}-hint`} className="text-muted-foreground text-sm">
          {t.duplicates.reasonHint}
        </p>
        <p id={`${id}-count`} className="text-muted-foreground text-sm">
          {t.duplicates.reasonCount(codePointLength(reason.trim()), CLOSURE_REASON_MAX)}
        </p>
        {error ? (
          <p id={`${id}-error`} role="alert" className="text-destructive text-sm">
            {error}
          </p>
        ) : null}
      </fieldset>

      {conflict ? (
        <Alert role="alert" variant="destructive">
          <TriangleAlert aria-hidden />
          <AlertTitle>{t.duplicates.errors.conflictTitle}</AlertTitle>
          <AlertDescription>
            <p>{t.duplicates.errors.conflictBody}</p>
            {conflict.correlationId ? (
              <p className="text-xs opacity-80">{t.common.reference(conflict.correlationId)}</p>
            ) : null}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-2"
              onClick={() => {
                // The pair may not be a candidate any more, so the decision starts again from what is shown.
                void queryClient.invalidateQueries({ queryKey: issueKeys.all });
                onClose();
              }}
            >
              <RefreshCw aria-hidden />
              {t.duplicates.errors.reload}
            </Button>
          </AlertDescription>
        </Alert>
      ) : failure ? (
        <ErrorState error={failure} />
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton pending={mutation.isPending} pendingLabel={texts.submitting} disabled={!!conflict}>
          {texts.submit}
        </SubmitButton>
        <Button type="button" variant="ghost" disabled={mutation.isPending} onClick={onClose}>
          {t.duplicates.back}
        </Button>
      </div>
    </form>
  );
}

function Reports({ title, reports }: { title: string; reports: readonly string[] }) {
  return (
    <div className="space-y-1">
      <h4 className="text-muted-foreground text-sm font-medium">{title}</h4>
      {reports.length === 0 ? <p className="text-sm">{t.duplicates.noReport}</p> : null}
      {reports.map((text, index) => (
        <blockquote key={index} className="border-l-2 pl-3 text-sm break-words whitespace-pre-wrap">
          {text}
        </blockquote>
      ))}
    </div>
  );
}

function PairHeader({ other }: { other: DuplicateCandidate | Association }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <h3 className="text-sm font-semibold">{t.duplicates.candidate(formatDateTime(other.createdAt))}</h3>
      <IssueStateBadge state={other.state} />
      <Link to="/issues/$issueId" params={{ issueId: other.issueId }} className="text-sm underline underline-offset-4">
        {t.duplicates.openOther}
      </Link>
    </div>
  );
}

function Candidate({ candidate, own }: { candidate: DuplicateCandidate; own: readonly string[] }) {
  return (
    <>
      <PairHeader other={candidate} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Reports title={t.duplicates.thisReport} reports={own} />
        <Reports title={t.duplicates.otherReport} reports={candidate.reports} />
      </div>
      <div className="space-y-1 text-sm">
        <h4 className="text-muted-foreground font-medium">{t.duplicates.why}</h4>
        <ul className="list-disc space-y-1 pl-5">
          <li>{t.duplicates.sameArea(candidate.areaLabel)}</li>
          <li>{t.duplicates.apart(candidate.hoursApart)}</li>
          <li className="break-words">{t.duplicates.sharedWords(candidate.sharedWords)}</li>
          {candidate.sameCategory ? <li>{t.duplicates.sameCategory}</li> : null}
        </ul>
      </div>
    </>
  );
}

function Decided({ association }: { association: Association }) {
  const linked = association.status === "linked";
  return (
    <>
      <PairHeader other={association} />
      <div className="space-y-1 text-sm">
        <Badge variant={linked ? "default" : "outline"}>
          {linked ? <Link2 aria-hidden /> : <Link2Off aria-hidden />}
          {t.duplicates.statuses[association.status]}
        </Badge>
        <p className="text-muted-foreground">{t.duplicates.decidedAt(formatDateTime(association.decidedAt))}</p>
        <p className="break-words whitespace-pre-wrap">
          <span className="text-muted-foreground">{t.duplicates.reasonLabel}: </span>
          {association.reason}
        </p>
      </div>
    </>
  );
}

function Pairs({ review, onDone }: { review: DuplicateReview; onDone: (message: string | null) => void }) {
  const [open, setOpen] = useState<Decision | null>(null);

  const decisions = (other: DuplicateCandidate | Association, actions: readonly AssociationAction[]) =>
    open?.otherIssueId === other.issueId ? (
      <DecisionForm
        key={open.action}
        issueId={review.issueId}
        decision={open}
        onClose={() => setOpen(null)}
        onDone={(message) => {
          setOpen(null);
          onDone(message);
        }}
      />
    ) : (
      <div className="flex flex-wrap gap-3">
        {actions.map((action) => (
          <Button
            key={action}
            type="button"
            size="sm"
            variant="outline"
            // Several pairs have the same buttons: say which one each belongs to.
            aria-label={`${t.duplicates.actions[action].open}: ${t.duplicates.candidate(formatDateTime(other.createdAt))}`}
            onClick={() => {
              onDone(null);
              setOpen({
                action,
                otherIssueId: other.issueId,
                version: review.version,
                otherVersion: other.version,
              });
            }}
          >
            {t.duplicates.actions[action].open}
          </Button>
        ))}
      </div>
    );

  return (
    <>
      {review.candidates.length > 0 ? (
        <>
          <p className="text-muted-foreground text-sm">
            {t.duplicates.hint(review.windowDays)} {review.source === "rules" ? t.duplicates.source : null}
          </p>
          <ul className="space-y-4">
            {review.candidates.map((candidate) => (
              <li key={candidate.issueId} className="space-y-4 rounded-md border p-4">
                <Candidate candidate={candidate} own={review.reports} />
                {decisions(candidate, ["confirm", "reject"])}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="text-muted-foreground text-sm">{t.duplicates.empty}</p>
      )}
      {review.associations.length > 0 ? (
        <section className="space-y-3">
          <h3 className="text-sm font-semibold">{t.duplicates.decided}</h3>
          <ul className="space-y-4">
            {review.associations.map((association) => (
              <li key={association.issueId} className="space-y-3 rounded-md border p-4">
                <Decided association={association} />
                {decisions(association, ["undo"])}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

/**
 * US-05, for the building's administrators: other issues that may be the same fault, with the reasons and both
 * reports side by side, and the pairs already decided. Loads on its own, so when it fails or finds nothing the rest of
 * the page works as before.
 */
export function DuplicatesPanel({ issue }: { issue: Issue }) {
  const { issues } = useServices();
  const duplicates = useQuery(duplicatesQuery(issues, issue.issueId));
  const [notice, setNotice] = useState<string | null>(null);

  return (
    <Card>
      <CardHeader>
        <h2 className="text-base font-semibold">{t.duplicates.title}</h2>
      </CardHeader>
      <CardContent className="space-y-4">
        {notice ? (
          <p role="status" className="flex items-center gap-2 text-sm">
            <CircleCheck className="size-4" aria-hidden />
            {notice}
          </p>
        ) : null}
        {duplicates.isPending ? (
          <div role="status">
            <span className="sr-only">{t.common.loading}</span>
            <Skeleton className="h-16 w-full" />
          </div>
        ) : duplicates.isError ? (
          <ErrorState error={duplicates.error} onRetry={() => void duplicates.refetch()} />
        ) : (
          <Pairs review={duplicates.data} onDone={setNotice} />
        )}
      </CardContent>
    </Card>
  );
}
