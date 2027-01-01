import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CircleCheck, ClipboardCheck, Play, RefreshCw, TriangleAlert, Undo2 } from "lucide-react";
import { type FormEvent, type ReactNode, useId, useRef, useState } from "react";
import { useServices } from "@/app/context";
import {
  COMPLETION_SUMMARY_MAX,
  COMPLETION_SUMMARY_MIN,
  type Completion,
  type CompletionReportInput,
  EXECUTION_REASON_MAX,
  textViolation,
} from "@/contracts/dispatch";
import { codePointLength } from "@/contracts/issue";
import {
  reportCompletionMutation,
  requestReworkMutation,
  startWorkMutation,
  type WorkScope,
} from "@/features/interventions/api";
import { interventionStateText, issueStateText, serverFieldErrors } from "@/features/interventions/form-helpers";
import { fromLocalInput, toLocalInput } from "@/features/interventions/window-input";
import { ErrorState } from "@/shared/components/error-state";
import { SubmitButton } from "@/shared/components/submit-button";
import { t } from "@/shared/i18n";
import { type ApiError, isApiError } from "@/shared/lib/errors";
import { formatDateTime, timeAgo } from "@/shared/lib/format";
import { randomId } from "@/shared/lib/id";
import { Alert, AlertDescription, AlertTitle } from "@/shared/ui/alert";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import { Textarea } from "@/shared/ui/textarea";

/** The issue states that take no more work (`InterventionExecution.CLOSED_ISSUE`). */
const CLOSED_ISSUE = ["resolved", "cancelled"];

/**
 * `409 INVALID_TRANSITION` names the intervention's state, or the issue's once it is resolved or cancelled.
 * `cancelled` can be either one, and both are worded the same.
 */
const currentStateText = (error: ApiError) => {
  const state = String(error.extensions["currentState"] ?? "");
  return CLOSED_ISSUE.includes(state) ? issueStateText(state) : interventionStateText(state);
};

/**
 * Every completion report, newest first: who reported it, when the work was done, what was done, and, once sent back,
 * why. `reason` (the administrator's, for reporting on the contractor's behalf) is shown only when Dispatch sends it,
 * which it does to administrators only.
 */
export function CompletionHistory({ completions, now }: { completions: readonly Completion[]; now: Date }) {
  if (completions.length === 0) return null;
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-medium">{t.work.history}</h3>
      <ol className="space-y-3">
        {[...completions].reverse().map((report) => (
          <li key={report.number} className="space-y-2 rounded-md border p-3 text-sm">
            <p className="font-medium">
              {t.work.reportTitle(report.number)}
              <span className="text-muted-foreground font-normal">
                {` · ${report.reporterRole === "administrator" ? t.work.byAdministrator : t.work.byContractor}`}
              </span>
            </p>
            <dl className="grid gap-2 sm:grid-cols-[auto_1fr] sm:gap-x-6">
              <dt className="text-muted-foreground">{t.work.performedAt}</dt>
              <dd>
                <time dateTime={report.performedAt}>{formatDateTime(report.performedAt)}</time>
              </dd>
              <dt className="text-muted-foreground">{t.work.reportedAt}</dt>
              <dd>
                <time dateTime={report.reportedAt}>{timeAgo(report.reportedAt, now)}</time>
              </dd>
              <dt className="text-muted-foreground">{t.work.whatWasDone}</dt>
              <dd className="break-words whitespace-pre-wrap">{report.summary}</dd>
              {report.reason ? (
                <>
                  <dt className="text-muted-foreground">{t.work.adminReason}</dt>
                  <dd className="break-words whitespace-pre-wrap">{report.reason}</dd>
                </>
              ) : null}
              {report.reworkReason ? (
                <>
                  <dt className="text-muted-foreground">{t.work.sentBack}</dt>
                  <dd className="space-y-1">
                    {report.reworkRequestedAt ? (
                      <time dateTime={report.reworkRequestedAt}>{timeAgo(report.reworkRequestedAt, now)}</time>
                    ) : null}
                    <p className="break-words whitespace-pre-wrap">
                      <span className="text-muted-foreground">{t.work.sentBackReason}: </span>
                      {report.reworkReason}
                    </p>
                  </dd>
                </>
              ) : null}
            </dl>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** A `409` from a work command: someone changed the intervention first, or it (or the issue) moved on. */
export function ConflictAlert({ error, onReload }: { error: ApiError; onReload: () => void }) {
  const invalid = error.code === "INVALID_TRANSITION";
  return (
    <Alert variant="destructive">
      <TriangleAlert aria-hidden />
      <AlertTitle>{invalid ? t.work.errors.notAllowedTitle : t.work.errors.conflictTitle}</AlertTitle>
      <AlertDescription>
        <p>{invalid ? t.work.errors.notAllowed(currentStateText(error)) : t.work.errors.conflictBody}</p>
        {error.correlationId ? <p className="text-xs opacity-80">{t.common.reference(error.correlationId)}</p> : null}
        <Button type="button" variant="outline" size="sm" className="mt-2" onClick={onReload}>
          <RefreshCw aria-hidden />
          {t.work.reload}
        </Button>
      </AlertDescription>
    </Alert>
  );
}

/** What the last work command did, announced to screen readers. */
export function WorkNotice({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="flex items-center gap-2 text-sm">
      <CircleCheck className="size-4" aria-hidden />
      {children}
    </p>
  );
}

/** What every work form shares: the version it is based on, the idempotency key, and the reload after a conflict. */
export interface WorkTarget {
  readonly interventionId: string;
  readonly version: number;
  /** Fetches the intervention again; resolves to its version now, if it is still there. */
  readonly reload: () => Promise<number | undefined>;
  /** Called when a command is sent, so what the previous one announced is no longer shown. */
  readonly onSend: () => void;
  /** Called once the command succeeded and the intervention was fetched again, with what to announce. */
  readonly onDone: (message: string) => void;
}

/** The contractor starts the work (optional). Shown while the intervention is `booked`. */
export function StartWork({ target }: { target: WorkTarget }) {
  const { dispatch } = useServices();
  const queryClient = useQueryClient();
  const mutation = useMutation(
    startWorkMutation(dispatch, queryClient, target.interventionId, () => target.onDone(t.work.started)),
  );
  const idempotencyKey = useRef<string | null>(null);
  const [basis, setBasis] = useState(target.version);
  const conflict = isApiError(mutation.error, 409) ? mutation.error : null;

  async function reload() {
    idempotencyKey.current = null;
    mutation.reset();
    const latest = await target.reload();
    if (latest !== undefined) setBasis(latest);
  }

  return (
    <div className="space-y-2">
      <Button
        type="button"
        variant="outline"
        disabled={mutation.isPending}
        onClick={() => {
          idempotencyKey.current ??= randomId();
          target.onSend();
          mutation.mutate(
            { version: basis, idempotencyKey: idempotencyKey.current },
            {
              onSuccess: () => {
                idempotencyKey.current = null;
              },
            },
          );
        }}
      >
        <Play aria-hidden />
        {mutation.isPending ? t.work.starting : t.work.start}
      </Button>
      <p className="text-muted-foreground text-sm">{t.work.startHint}</p>
      {conflict ? (
        <ConflictAlert error={conflict} onReload={() => void reload()} />
      ) : mutation.isError ? (
        <ErrorState error={mutation.error} />
      ) : null}
    </div>
  );
}

const COMPLETION_FIELDS = ["summary", "performedAt", "reason"] as const;
type CompletionField = (typeof COMPLETION_FIELDS)[number];
type CompletionErrors = Partial<Record<CompletionField, string>>;
const COMPLETION_SERVER_FIELDS: Record<string, CompletionField> = {
  summary: "summary",
  performedAt: "performedAt",
  reason: "reason",
};
const completionMessage = (field: CompletionField, reason: string) =>
  t.work.errors[field][reason] ?? t.work.errors.unknown;

export interface CompletionDraft {
  readonly summary: string;
  /** A `datetime-local` value, in the browser's time zone. */
  readonly performedAt: string;
  readonly reason: string;
}

/**
 * The same checks as Dispatch's `InterventionExecution.validateCompletion`: a summary of 10–2,000 characters, when
 * the work was done (not in the future), and the administrator's reason (1–500) when they report it for the contractor.
 */
function validateCompletion(
  draft: CompletionDraft,
  byAdministrator: boolean,
  now: Date,
): { errors: CompletionErrors; report?: CompletionReportInput } {
  const errors: CompletionErrors = {};
  const summary = textViolation(draft.summary, COMPLETION_SUMMARY_MIN, COMPLETION_SUMMARY_MAX);
  if (summary) errors.summary = completionMessage("summary", summary);
  const performedAt = fromLocalInput(draft.performedAt);
  if (!draft.performedAt) errors.performedAt = completionMessage("performedAt", "required");
  else if (!performedAt) errors.performedAt = completionMessage("performedAt", "invalid_format");
  else if (Date.parse(performedAt) > now.getTime()) errors.performedAt = completionMessage("performedAt", "in_future");
  const reason = byAdministrator ? textViolation(draft.reason, 1, EXECUTION_REASON_MAX) : null;
  if (reason) errors.reason = completionMessage("reason", reason);
  if (Object.keys(errors).length > 0 || !performedAt) return { errors };
  return {
    errors,
    report: {
      summary: draft.summary.trim(),
      performedAt,
      ...(byAdministrator ? { reason: draft.reason.trim() } : {}),
    },
  };
}

/**
 * US-09: the work is reported done, by the assigned contractor, or by an administrator for them with a reason. Sent
 * with the version the form was opened on (`If-Match`), so a change made meanwhile is never overwritten: the form says
 * so and offers to reload.
 */
export function CompletionForm({
  target,
  scope,
  byAdministrator,
  onCancel,
  savedDraft,
  onDraftChange,
}: {
  target: WorkTarget;
  scope: WorkScope;
  byAdministrator: boolean;
  onCancel?: () => void;
  /**
   * What was typed before the form was mounted again, for example when the contractor starts the work: the form then
   * takes the new version as its basis, but keeps the text. Cleared once the report is sent.
   */
  savedDraft?: CompletionDraft | null;
  onDraftChange?: (draft: CompletionDraft | null) => void;
}) {
  const { dispatch, clock } = useServices();
  const queryClient = useQueryClient();
  const mutation = useMutation(
    reportCompletionMutation(dispatch, queryClient, target.interventionId, scope, () => {
      onDraftChange?.(null);
      target.onDone(t.work.completed);
    }),
  );
  const id = useId();
  const [draft, setDraft] = useState<CompletionDraft>(
    () =>
      savedDraft ?? {
        summary: "",
        performedAt: toLocalInput(clock.now().toISOString()),
        reason: "",
      },
  );
  const [errors, setErrors] = useState<CompletionErrors>({});
  const [basis, setBasis] = useState(target.version);
  const idempotencyKey = useRef<string | null>(null);
  const fieldId = (field: CompletionField) => `${id}-${field}`;

  function change(patch: Partial<CompletionDraft>) {
    if (mutation.isPending) return;
    idempotencyKey.current = null;
    if (!isApiError(mutation.error, 409)) mutation.reset();
    const next = { ...draft, ...patch };
    setDraft(next);
    onDraftChange?.(next);
  }

  function focusFirst(next: CompletionErrors) {
    const first = COMPLETION_FIELDS.find((field) => next[field]);
    if (first) document.getElementById(fieldId(first))?.focus();
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const { errors: next, report } = validateCompletion(draft, byAdministrator, clock.now());
    if (!report) {
      setErrors(next);
      focusFirst(next);
      return;
    }
    setErrors({});
    idempotencyKey.current ??= randomId();
    target.onSend();
    mutation.mutate(
      { version: basis, report, idempotencyKey: idempotencyKey.current },
      {
        onSuccess: () => {
          idempotencyKey.current = null;
        },
        onError: (error) => {
          const fields = serverFieldErrors(error, COMPLETION_SERVER_FIELDS, completionMessage);
          if (fields) {
            setErrors(fields);
            focusFirst(fields);
          }
        },
      },
    );
  }

  async function reload() {
    idempotencyKey.current = null;
    mutation.reset();
    const latest = await target.reload();
    if (latest !== undefined) setBasis(latest);
  }

  const failure =
    mutation.isError && !serverFieldErrors(mutation.error, COMPLETION_SERVER_FIELDS, completionMessage)
      ? mutation.error
      : null;
  const conflict = isApiError(failure, 409) ? failure : null;
  const describedBy = (field: CompletionField, ...extra: string[]) =>
    [...extra, errors[field] ? `${fieldId(field)}-error` : null].filter(Boolean).join(" ") || undefined;
  const fieldError = (field: CompletionField) =>
    errors[field] ? (
      <p id={`${fieldId(field)}-error`} className="text-destructive text-sm">
        {errors[field]}
      </p>
    ) : null;

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5" aria-labelledby={`${id}-title`}>
      <div className="space-y-1">
        <h3 id={`${id}-title`} className="text-sm font-semibold">
          {byAdministrator ? t.work.completeForTitle : t.work.completeTitle}
        </h3>
        <p className="text-muted-foreground text-sm">
          {byAdministrator ? t.work.completeForIntro : t.work.completeIntro}
        </p>
      </div>

      {Object.keys(errors).length > 0 ? (
        <p role="alert" className="text-destructive text-sm font-medium">
          {t.work.errors.form}
        </p>
      ) : null}

      <fieldset disabled={mutation.isPending} className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor={fieldId("summary")}>{t.work.summaryLabel}</Label>
          <Textarea
            id={fieldId("summary")}
            value={draft.summary}
            onChange={(event) => change({ summary: event.target.value })}
            aria-invalid={errors.summary ? true : undefined}
            aria-describedby={describedBy("summary", `${fieldId("summary")}-hint`)}
          />
          <p id={`${fieldId("summary")}-hint`} className="text-muted-foreground text-sm">
            {t.work.summaryHint} {t.work.count(codePointLength(draft.summary.trim()), COMPLETION_SUMMARY_MAX)}
          </p>
          {fieldError("summary")}
        </div>

        <div className="space-y-2">
          <Label htmlFor={fieldId("performedAt")}>{t.work.performedAtLabel}</Label>
          <Input
            id={fieldId("performedAt")}
            type="datetime-local"
            value={draft.performedAt}
            onChange={(event) => change({ performedAt: event.target.value })}
            aria-invalid={errors.performedAt ? true : undefined}
            aria-describedby={describedBy("performedAt")}
            className="max-w-64"
          />
          {fieldError("performedAt")}
        </div>

        {byAdministrator ? (
          <div className="space-y-2">
            <Label htmlFor={fieldId("reason")}>{t.work.reasonLabel}</Label>
            <Textarea
              id={fieldId("reason")}
              value={draft.reason}
              onChange={(event) => change({ reason: event.target.value })}
              aria-invalid={errors.reason ? true : undefined}
              aria-describedby={describedBy("reason", `${fieldId("reason")}-hint`)}
            />
            <p id={`${fieldId("reason")}-hint`} className="text-muted-foreground text-sm">
              {t.work.reasonHint}
            </p>
            {fieldError("reason")}
          </div>
        ) : null}
      </fieldset>

      {conflict ? (
        <ConflictAlert error={conflict} onReload={() => void reload()} />
      ) : failure ? (
        <ErrorState error={failure} />
      ) : null}

      <div className="flex flex-wrap gap-2">
        <SubmitButton pending={mutation.isPending} pendingLabel={t.work.submittingCompletion}>
          <ClipboardCheck aria-hidden />
          {t.work.submitCompletion}
        </SubmitButton>
        {onCancel ? (
          <Button type="button" variant="ghost" onClick={onCancel} disabled={mutation.isPending}>
            {t.work.cancel}
          </Button>
        ) : null}
      </div>
    </form>
  );
}

/**
 * US-09: the building's administrator sends the latest report back, with what still needs doing (1–500 characters,
 * which the contractor sees). The intervention is `in_progress` again and the report stays in the history.
 */
export function ReworkForm({ target, issueId }: { target: WorkTarget; issueId: string }) {
  const { dispatch } = useServices();
  const queryClient = useQueryClient();
  const mutation = useMutation(
    requestReworkMutation(dispatch, queryClient, issueId, target.interventionId, () => target.onDone(t.work.reworked)),
  );
  const id = useId();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [basis, setBasis] = useState(target.version);
  const idempotencyKey = useRef<string | null>(null);
  const fieldId = `${id}-reason`;
  const message = (code: string) => t.work.errors.reason[code] ?? t.work.errors.unknown;

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const violation = textViolation(reason, 1, EXECUTION_REASON_MAX);
    if (violation) {
      setError(message(violation));
      document.getElementById(fieldId)?.focus();
      return;
    }
    setError(null);
    idempotencyKey.current ??= randomId();
    target.onSend();
    mutation.mutate(
      { version: basis, reason: reason.trim(), idempotencyKey: idempotencyKey.current },
      {
        onSuccess: () => {
          idempotencyKey.current = null;
        },
        onError: (failure) => {
          const fields = serverFieldErrors(failure, { reason: "reason" as const }, (_field, code) => message(code));
          if (fields?.reason) {
            setError(fields.reason);
            document.getElementById(fieldId)?.focus();
          }
        },
      },
    );
  }

  async function reload() {
    idempotencyKey.current = null;
    mutation.reset();
    const latest = await target.reload();
    if (latest !== undefined) setBasis(latest);
  }

  const failure = mutation.isError && !isApiError(mutation.error, 400) ? mutation.error : null;
  const conflict = isApiError(failure, 409) ? failure : null;

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4" aria-labelledby={`${id}-title`}>
      <div className="space-y-1">
        <h3 id={`${id}-title`} className="text-sm font-semibold">
          {t.work.reworkTitle}
        </h3>
        <p className="text-muted-foreground text-sm">{t.work.reworkIntro}</p>
      </div>
      <fieldset disabled={mutation.isPending} className="space-y-2">
        <Label htmlFor={fieldId}>{t.work.reworkReasonLabel}</Label>
        <Textarea
          id={fieldId}
          value={reason}
          onChange={(event) => {
            idempotencyKey.current = null;
            if (!isApiError(mutation.error, 409)) mutation.reset();
            setReason(event.target.value);
          }}
          aria-invalid={error ? true : undefined}
          aria-describedby={[`${fieldId}-hint`, error ? `${fieldId}-error` : null].filter(Boolean).join(" ")}
        />
        <p id={`${fieldId}-hint`} className="text-muted-foreground text-sm">
          {t.work.reworkReasonHint} {t.work.count(codePointLength(reason.trim()), EXECUTION_REASON_MAX)}
        </p>
        {error ? (
          <p id={`${fieldId}-error`} className="text-destructive text-sm">
            {error}
          </p>
        ) : null}
      </fieldset>
      {conflict ? (
        <ConflictAlert error={conflict} onReload={() => void reload()} />
      ) : failure ? (
        <ErrorState error={failure} />
      ) : null}
      <SubmitButton pending={mutation.isPending} pendingLabel={t.work.submittingRework}>
        <Undo2 aria-hidden />
        {t.work.submitRework}
      </SubmitButton>
    </form>
  );
}
