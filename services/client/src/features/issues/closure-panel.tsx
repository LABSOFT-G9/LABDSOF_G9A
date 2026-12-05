import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleCheck, Clock, Info, RefreshCw, TriangleAlert } from "lucide-react";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { useServices } from "@/app/context";
import {
  CLOSURE_REASON_MAX,
  closureReasonViolation,
  codePointLength,
  FieldViolationsSchema,
  type Issue,
  type IssueState,
  type ReopenReason,
  ReopenReasonSchema,
} from "@/contracts/issue";
import { activeIntervention, issueInterventionsQuery } from "@/features/interventions";
import {
  type ClosureAction,
  closureMutation,
  historyQuery,
  issueKeys,
  issueQuery,
  PROCESSING_POLL_MS,
} from "@/features/issues/api";
import { ErrorState } from "@/shared/components/error-state";
import { SubmitButton } from "@/shared/components/submit-button";
import { t } from "@/shared/i18n";
import { type ApiError, isApiError } from "@/shared/lib/errors";
import { formatDateTime } from "@/shared/lib/format";
import { randomId } from "@/shared/lib/id";
import { Alert, AlertDescription, AlertTitle } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Card, CardContent, CardHeader } from "@/shared/ui/card";
import { Label } from "@/shared/ui/label";
import { NativeSelect } from "@/shared/ui/native-select";
import { Textarea } from "@/shared/ui/textarea";

const isClosed = (state: IssueState) => state === "resolved" || state === "cancelled";
const stateText = (state: string) => t.issues.states[state as IssueState] ?? state;

/** What the service allows from each state (`IssueClosing`, technical design §3.1). `cancelled` is final. */
function allowedActions(state: IssueState): readonly ClosureAction[] {
  if (state === "resolved") return ["reopen"];
  if (state === "cancelled") return [];
  return state === "awaiting_validation" ? ["validate", "manual", "cancel"] : ["manual", "cancel"];
}

const FIELDS = ["reasonCode", "reason"] as const;
type Field = (typeof FIELDS)[number];
type FieldErrors = Partial<Record<Field, string>>;

const fieldMessage = (field: Field, reason: string) => t.closure.errors[field][reason] ?? t.closure.errors.unknown;

function serverFieldErrors(error: unknown): FieldErrors | null {
  if (!isApiError(error, 400)) return null;
  const violations = FieldViolationsSchema.safeParse(error.extensions["errors"]);
  if (!violations.success) return null;
  const errors: FieldErrors = {};
  for (const { field, reason } of violations.data) {
    const mine = FIELDS.find((name) => name === field);
    if (mine) errors[mine] ??= fieldMessage(mine, reason);
  }
  return Object.keys(errors).length > 0 ? errors : null;
}

function LastUpdate({ at }: { at: string | undefined }) {
  return at ? <p>{t.closure.lastUpdate(formatDateTime(at))}</p> : null;
}

/** Why the service refused (`409`), and a reload. Nothing was changed. */
function ConflictAlert({
  error,
  action,
  lastUpdate,
  onReload,
}: {
  error: ApiError;
  action: ClosureAction;
  lastUpdate: string | undefined;
  onReload: () => void;
}) {
  const state = String(error.extensions["currentState"] ?? "");
  // An open issue refuses a validation only while the completion report has not reached it (technical design §3.3).
  const notReported = error.code === "INVALID_TRANSITION" && action === "validate" && !isClosed(state as IssueState);
  const [title, body] =
    error.code === "INTERVENTION_ENDING"
      ? [t.closure.errors.endingTitle, t.closure.errors.ending]
      : error.code === "INVALID_TRANSITION"
        ? [
            t.closure.errors.notAllowedTitle,
            notReported
              ? t.closure.errors.notReportedYet(stateText(state))
              : t.closure.errors.notAllowed(stateText(state)),
          ]
        : [t.issues.conflictTitle, t.closure.errors.conflictBody];
  return (
    <Alert role="alert" variant="destructive">
      <TriangleAlert aria-hidden />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>
        <p>{body}</p>
        {notReported ? <LastUpdate at={lastUpdate} /> : null}
        {error.correlationId ? <p className="text-xs opacity-80">{t.common.reference(error.correlationId)}</p> : null}
        <Button type="button" variant="outline" size="sm" className="mt-2" onClick={onReload}>
          <RefreshCw aria-hidden />
          {t.issues.reload}
        </Button>
      </AlertDescription>
    </Alert>
  );
}

/**
 * One decision, with its reason. Sent with the version the form was opened on (`If-Match`), like the triage form: a
 * change made meanwhile is never overwritten. The form says so, keeps what was written and offers to reload.
 */
function ClosureForm({
  issue,
  action,
  lastUpdate,
  validationBlocked,
  onClose,
  onDone,
}: {
  issue: Issue;
  action: ClosureAction;
  lastUpdate: string | undefined;
  /**
   * The work cannot be validated now: Issue and Dispatch disagree on whether it is waiting for validation (technical
   * design §3.3), or Dispatch's view of it is not known.
   */
  validationBlocked: boolean;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { issues } = useServices();
  const queryClient = useQueryClient();
  const mutation = useMutation(closureMutation(issues, queryClient, issue.issueId));
  const id = useId();
  const [reason, setReason] = useState("");
  const [reasonCode, setReasonCode] = useState<ReopenReason | "">("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [basis, setBasis] = useState(issue.version);
  const idempotencyKey = useRef<string | null>(null);
  const texts = t.closure.actions[action];
  const fieldId = (field: Field) => `${id}-${field}`;

  // Work sent back (or reported again) after this form was opened: Issue has not heard yet and would still accept the
  // validation. Close the form, unless it was already sent; the card above says what is on its way.
  const validationStale = action === "validate" && validationBlocked && !mutation.isPending && !mutation.isSuccess;
  useEffect(() => {
    if (validationStale) onClose();
  }, [validationStale, onClose]);

  function change(apply: () => void) {
    if (mutation.isPending) return;
    idempotencyKey.current = null;
    if (!isApiError(mutation.error, 409)) mutation.reset();
    apply();
  }

  function showErrors(next: FieldErrors) {
    setErrors(next);
    const first = FIELDS.find((field) => next[field]);
    if (first) document.getElementById(fieldId(first))?.focus();
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const next: FieldErrors = {};
    if (action === "reopen" && !reasonCode) next.reasonCode = fieldMessage("reasonCode", "required");
    const violation = closureReasonViolation(reason, action !== "validate");
    if (violation) next.reason = fieldMessage("reason", violation);
    showErrors(next);
    if (Object.keys(next).length > 0) return;

    idempotencyKey.current ??= randomId();
    mutation.mutate(
      {
        version: basis,
        action,
        reason: reason.trim(),
        ...(reasonCode ? { reasonCode } : {}),
        idempotencyKey: idempotencyKey.current,
      },
      {
        onSuccess: () => {
          idempotencyKey.current = null;
          onDone(texts.done);
        },
        onError: (error) => {
          const fields = serverFieldErrors(error);
          if (fields) showErrors(fields);
        },
      },
    );
  }

  async function reload() {
    idempotencyKey.current = null;
    mutation.reset();
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: issueKeys.all }),
      queryClient.invalidateQueries({ queryKey: ["interventions"] }),
    ]);
    // The administrator has now seen the latest version: decide on it from here, if this is still possible.
    const latest = queryClient.getQueryData(issueQuery(issues, issue.issueId).queryKey);
    if (!latest) return;
    if (allowedActions(latest.state).includes(action)) setBasis(latest.version);
    else onClose();
  }

  const failure = mutation.isError && !serverFieldErrors(mutation.error) ? mutation.error : null;
  const conflict = isApiError(failure, 409) ? failure : null;
  const changedMeanwhile = issue.version > basis && !conflict && !mutation.isPending && !mutation.isSuccess;
  const describedBy = (field: Field, ...extra: string[]) =>
    [...extra, errors[field] ? `${fieldId(field)}-error` : null].filter(Boolean).join(" ") || undefined;
  const fieldError = (field: Field) =>
    errors[field] ? (
      <p id={`${fieldId(field)}-error`} className="text-destructive text-sm">
        {errors[field]}
      </p>
    ) : null;

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5" aria-labelledby={`${id}-title`}>
      <div className="space-y-1">
        <h3 id={`${id}-title`} className="text-sm font-semibold">
          {texts.title}
        </h3>
        <p className="text-muted-foreground text-sm">{texts.intro}</p>
      </div>

      {Object.keys(errors).length > 0 ? (
        <p role="alert" className="text-destructive text-sm font-medium">
          {t.closure.errors.summary}
        </p>
      ) : null}

      <fieldset disabled={mutation.isPending} className="space-y-5">
        {action === "reopen" ? (
          <div className="space-y-2">
            <Label htmlFor={fieldId("reasonCode")}>{t.closure.reopenReasonLabel}</Label>
            <NativeSelect
              id={fieldId("reasonCode")}
              value={reasonCode}
              onChange={(event) => change(() => setReasonCode(event.target.value as ReopenReason | ""))}
              aria-invalid={errors.reasonCode ? true : undefined}
              aria-describedby={describedBy("reasonCode")}
            >
              <option value="">{t.closure.chooseReopenReason}</option>
              {ReopenReasonSchema.options.map((code) => (
                <option key={code} value={code}>
                  {t.closure.reopenReasons[code]}
                </option>
              ))}
            </NativeSelect>
            {fieldError("reasonCode")}
          </div>
        ) : null}

        <div className="space-y-2">
          <Label htmlFor={fieldId("reason")}>
            {action === "validate" ? t.closure.optionalReasonLabel : t.closure.reasonLabel}
          </Label>
          <Textarea
            id={fieldId("reason")}
            value={reason}
            onChange={(event) => change(() => setReason(event.target.value))}
            aria-invalid={errors.reason ? true : undefined}
            aria-describedby={describedBy("reason", `${fieldId("reason")}-hint`, `${fieldId("reason")}-count`)}
          />
          <p id={`${fieldId("reason")}-hint`} className="text-muted-foreground text-sm">
            {t.closure.reasonHint}
          </p>
          <p id={`${fieldId("reason")}-count`} className="text-muted-foreground text-sm">
            {t.closure.reasonCount(codePointLength(reason.trim()), CLOSURE_REASON_MAX)}
          </p>
          {fieldError("reason")}
        </div>
      </fieldset>

      {changedMeanwhile ? (
        <Alert>
          <Info aria-hidden />
          <AlertTitle>{t.issues.changedMeanwhileTitle}</AlertTitle>
          <AlertDescription>
            <p>{t.closure.errors.changedMeanwhileBody}</p>
            <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => void reload()}>
              <RefreshCw aria-hidden />
              {t.issues.reload}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {conflict ? (
        <ConflictAlert error={conflict} action={action} lastUpdate={lastUpdate} onReload={() => void reload()} />
      ) : failure ? (
        <ErrorState error={failure} />
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton
          pending={mutation.isPending}
          pendingLabel={texts.submitting}
          variant={action === "cancel" ? "destructive" : "default"}
        >
          {texts.submit}
        </SubmitButton>
        <Button type="button" variant="ghost" disabled={mutation.isPending} onClick={onClose}>
          {t.closure.back}
        </Button>
      </div>
    </form>
  );
}

/**
 * US-09, for the building's administrators: validate the reported work, close or cancel the issue, or reopen a
 * resolved one. Issue records the decision; Dispatch learns it a little later and ends the intervention. So the panel
 * compares the two services' views, and asks both again until they agree:
 * - while Issue does not know yet that the work was reported as done (or sent back), it says so with the time of the
 *   issue's last update (technical design §3.3), and the work cannot be validated;
 * - after a closure, it shows the intervention that has not ended yet, until it has.
 */
export function ClosurePanel({
  issue,
  inDispatch,
}: {
  issue: Issue;
  /** Whether Dispatch may have an intervention for this issue (not before triage). */
  inDispatch: boolean;
}) {
  const { issues, dispatch } = useServices();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState<ClosureAction | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const closed = isClosed(issue.state);

  const interventions = useQuery({
    ...issueInterventionsQuery(dispatch, issue.issueId),
    enabled: inDispatch,
    refetchInterval: (query) => (closed && activeIntervention(query.state.data) ? PROCESSING_POLL_MS : false),
  });
  const active = inDispatch ? activeIntervention(interventions.data) : undefined;
  const reported = active?.state === "completion_reported";
  const outOfStep = !closed && !!active && reported !== (issue.state === "awaiting_validation");
  // Without Dispatch's view (still loading, or failed), the two views cannot be compared, so the work is not validated.
  const dispatchUnknown = inDispatch && !closed && interventions.data === undefined;
  const validationBlocked = outOfStep || dispatchUnknown;
  const ending = closed ? active : undefined;

  useQuery({ ...issueQuery(issues, issue.issueId), refetchInterval: outOfStep ? PROCESSING_POLL_MS : false });
  const history = useQuery({
    ...historyQuery(issues, issue.issueId),
    refetchInterval: outOfStep || ending ? PROCESSING_POLL_MS : false,
  });
  const lastUpdate = history.data?.items.at(-1)?.occurredAt;
  const actions = allowedActions(issue.state).filter((action) => action !== "validate" || !validationBlocked);

  return (
    <Card>
      <CardHeader>
        <h2 className="text-base font-semibold">{t.closure.title}</h2>
      </CardHeader>
      <CardContent className="space-y-4">
        {notice ? (
          <p role="status" className="flex items-center gap-2 text-sm">
            <CircleCheck className="size-4" aria-hidden />
            {notice}
          </p>
        ) : null}
        <p className="text-muted-foreground text-sm">
          {issue.state === "cancelled"
            ? t.closure.cancelledHint
            : issue.state === "resolved"
              ? t.closure.resolvedHint
              : t.closure.openHint}
        </p>

        {outOfStep ? (
          <Alert>
            <Clock aria-hidden />
            <AlertTitle>{reported ? t.closure.reportOnItsWayTitle : t.closure.updateOnItsWayTitle}</AlertTitle>
            <AlertDescription>
              <p>{reported ? t.closure.reportOnItsWay : t.closure.updateOnItsWay}</p>
              <LastUpdate at={lastUpdate} />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-2"
                onClick={() => void queryClient.invalidateQueries({ queryKey: issueKeys.all })}
              >
                <RefreshCw aria-hidden />
                {t.closure.checkAgain}
              </Button>
            </AlertDescription>
          </Alert>
        ) : null}

        {dispatchUnknown && interventions.isError && issue.state === "awaiting_validation" ? (
          <Alert>
            <Clock aria-hidden />
            <AlertTitle>{t.closure.dispatchUnknownTitle}</AlertTitle>
            <AlertDescription>
              <p>{t.closure.dispatchUnknown}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-2"
                onClick={() => void interventions.refetch()}
              >
                <RefreshCw aria-hidden />
                {t.closure.checkAgain}
              </Button>
            </AlertDescription>
          </Alert>
        ) : null}

        {ending ? (
          <Alert>
            <Clock aria-hidden />
            <AlertTitle>{t.closure.endingTitle}</AlertTitle>
            <AlertDescription>
              {issue.state === "resolved"
                ? t.closure.ending(t.booking.interventionStates[ending.state])
                : t.closure.endingCancelled(t.booking.interventionStates[ending.state])}
            </AlertDescription>
          </Alert>
        ) : null}

        {open ? (
          <ClosureForm
            key={open}
            issue={issue}
            action={open}
            lastUpdate={lastUpdate}
            validationBlocked={validationBlocked}
            onClose={() => setOpen(null)}
            onDone={(message) => {
              setOpen(null);
              setNotice(message);
            }}
          />
        ) : actions.length > 0 ? (
          <div className="flex flex-wrap gap-3">
            {actions.map((action) => (
              <Button
                key={action}
                type="button"
                variant={action === "validate" ? "default" : "outline"}
                onClick={() => {
                  setNotice(null);
                  setOpen(action);
                }}
              >
                {t.closure.actions[action].open}
              </Button>
            ))}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
