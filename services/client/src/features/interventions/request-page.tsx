import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, CircleCheck, RefreshCw, TriangleAlert } from "lucide-react";
import { type FormEvent, useId, useRef, useState } from "react";
import { useServices } from "@/app/context";
import {
  type Assignment,
  type ContractorResponse,
  DECLINE_NOTE_MAX,
  type DeclineReason,
  DeclineReasonSchema,
  type Proposal,
  type ResponseDecision,
  TERMS_MAX,
  TERMS_MIN,
  textViolation,
} from "@/contracts/dispatch";
import { codePointLength } from "@/contracts/issue";
import { BookingStateBadge } from "@/features/interventions/booking-panel";
import {
  categoryText,
  interventionStateText,
  isNotCurrent,
  serverFieldErrors,
  termsMessage,
  validateWindow,
  windowText,
} from "@/features/interventions/form-helpers";
import { assignmentKeys, assignmentQuery, respondMutation } from "@/features/interventions/api";
import { AwaitingBadge } from "@/features/interventions/awaiting-badge";
import { ContractorWork } from "@/features/interventions/work-panel";
import { ErrorState } from "@/shared/components/error-state";
import { PageHeader } from "@/shared/components/page-header";
import { SubmitButton } from "@/shared/components/submit-button";
import { t } from "@/shared/i18n";
import { type ApiError, isApiError } from "@/shared/lib/errors";
import { randomId } from "@/shared/lib/id";
import { Alert, AlertDescription, AlertTitle } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card, CardContent, CardHeader } from "@/shared/ui/card";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import { NativeSelect } from "@/shared/ui/native-select";
import { Textarea } from "@/shared/ui/textarea";

/** `ProposalFields.cost`: at most seven digits and two decimals. */
const AMOUNT = /^[0-9]{1,7}(\.[0-9]{1,2})?$/;

const FIELDS = ["decision", "reason", "note", "start", "end", "terms", "cost"] as const;
type Field = (typeof FIELDS)[number];
type FieldErrors = Partial<Record<Field, string>>;

interface Draft {
  readonly decision: ResponseDecision | "";
  readonly reason: DeclineReason | "";
  readonly note: string;
  readonly start: string;
  readonly end: string;
  readonly terms: string;
  readonly cost: string;
}

/** Dispatch's field names as the form's. */
const SERVER_FIELDS: Record<string, Field> = {
  decision: "decision",
  reasonCode: "reason",
  note: "note",
  "window.start": "start",
  "window.end": "end",
  terms: "terms",
  "proposedCost.amount": "cost",
  "proposedCost.currency": "cost",
};

function message(field: Field, reason: string): string {
  switch (field) {
    case "decision":
      return t.requests.errors.decision[reason] ?? t.requests.errors.unknown;
    case "reason":
      return t.requests.errors.reason[reason] ?? t.requests.errors.unknown;
    case "note":
      return t.requests.errors.note[reason] ?? t.requests.errors.unknown;
    case "cost":
      return t.requests.errors.cost[reason] ?? t.requests.errors.unknown;
    default:
      return termsMessage(field, reason);
  }
}

/**
 * The same checks as Dispatch's `InterventionAgreement.validateResponse`, for the decision chosen; the fields of the
 * other decisions are neither checked nor sent.
 */
function validate(
  draft: Draft,
  proposalVersion: number,
  now: Date,
): { errors: FieldErrors; response?: ContractorResponse } {
  const errors: FieldErrors = {};
  if (!draft.decision) {
    errors.decision = message("decision", "required");
    return { errors };
  }
  if (draft.decision === "accept") return { errors, response: { proposalVersion, decision: "accept" } };
  if (draft.decision === "decline") {
    if (!draft.reason) errors.reason = message("reason", "required");
    const note = draft.note.trim();
    const noteViolation = note ? textViolation(note, 1, DECLINE_NOTE_MAX) : null;
    if (noteViolation) errors.note = message("note", noteViolation);
    if (Object.keys(errors).length > 0 || !draft.reason) return { errors };
    return {
      errors,
      response: { proposalVersion, decision: "decline", reasonCode: draft.reason, ...(note ? { note } : {}) },
    };
  }
  const window = validateWindow(draft, now, errors);
  const terms = textViolation(draft.terms, TERMS_MIN, TERMS_MAX);
  if (terms) errors.terms = message("terms", terms);
  const amount = draft.cost.trim();
  if (amount && !AMOUNT.test(amount)) errors.cost = message("cost", "invalid_format");
  else if (amount && Number(amount) <= 0) errors.cost = message("cost", "not_positive");
  if (Object.keys(errors).length > 0 || !window) return { errors };
  return {
    errors,
    response: {
      proposalVersion,
      decision: "counterpropose",
      window,
      terms: draft.terms.trim(),
      ...(amount ? { proposedCost: { amount, currency: "EUR" } } : {}),
    },
  };
}

/** The contractor's answer to the version sent to them: accept, decline (with a reason) or other terms. */
function ResponseForm({ request, onSent }: { request: Assignment; onSent: (decision: ResponseDecision) => void }) {
  const { dispatch, clock } = useServices();
  const queryClient = useQueryClient();
  const mutation = useMutation(respondMutation(dispatch, queryClient, request.interventionId));
  const id = useId();
  const [draft, setDraft] = useState<Draft>({
    decision: "",
    reason: "",
    note: "",
    start: "",
    end: "",
    terms: "",
    cost: "",
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  /** The request's version the answer is based on; moves only on an explicit reload. */
  const [basis, setBasis] = useState(request.version);
  const idempotencyKey = useRef<string | null>(null);
  const fieldId = (field: Field) => `${id}-${field}`;
  const focusFirst = (next: FieldErrors) => {
    const first = FIELDS.find((field) => next[field]);
    if (first) document.getElementById(fieldId(first))?.focus();
  };

  function change(patch: Partial<Draft>) {
    if (mutation.isPending) return;
    idempotencyKey.current = null;
    if (!isApiError(mutation.error, 409) && !isNotCurrent(mutation.error)) mutation.reset();
    setDraft((current) => ({ ...current, ...patch }));
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const { errors: next, response } = validate(draft, request.awaitingResponseTo ?? 0, clock.now());
    if (!response) {
      setErrors(next);
      focusFirst(next);
      return;
    }
    setErrors({});
    idempotencyKey.current ??= randomId();
    mutation.mutate(
      { version: basis, response, idempotencyKey: idempotencyKey.current },
      {
        onSuccess: () => {
          idempotencyKey.current = null;
          onSent(response.decision);
        },
        onError: (error) => {
          const found = serverFieldErrors(error, SERVER_FIELDS, message);
          if (found) {
            setErrors(found);
            focusFirst(found);
          }
        },
      },
    );
  }

  async function reload() {
    idempotencyKey.current = null;
    mutation.reset();
    await queryClient.invalidateQueries({ queryKey: assignmentKeys.detail(request.interventionId) });
    const latest = queryClient.getQueryData<Assignment>(assignmentKeys.detail(request.interventionId));
    if (latest) setBasis(latest.version);
  }

  const failure =
    mutation.isError && !serverFieldErrors(mutation.error, SERVER_FIELDS, message) ? mutation.error : null;
  const conflict: ApiError | null = isApiError(failure, 409) || isNotCurrent(failure) ? (failure as ApiError) : null;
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
        <h2 id={`${id}-title`} className="text-base font-semibold">
          {t.requests.respondTitle}
        </h2>
        <p className="text-muted-foreground text-sm">{t.requests.respondIntro}</p>
      </div>

      {Object.keys(errors).length > 0 ? (
        <p role="alert" className="text-destructive text-sm font-medium">
          {t.requests.errors.summary}
        </p>
      ) : null}

      <fieldset disabled={mutation.isPending} className="space-y-5">
        <fieldset
          id={fieldId("decision")}
          tabIndex={-1}
          className="space-y-2"
          aria-invalid={errors.decision ? true : undefined}
          aria-describedby={describedBy("decision")}
        >
          <legend className="mb-2 text-sm font-medium">{t.requests.decisionLegend}</legend>
          {(["accept", "decline", "counterpropose"] as const).map((decision) => (
            <div key={decision} className="flex items-center gap-3">
              <input
                id={`${fieldId("decision")}-${decision}`}
                type="radio"
                name={fieldId("decision")}
                value={decision}
                checked={draft.decision === decision}
                onChange={() => change({ decision })}
                className="accent-primary size-4"
              />
              <Label htmlFor={`${fieldId("decision")}-${decision}`}>{t.requests.decisions[decision]}</Label>
            </div>
          ))}
          {fieldError("decision")}
        </fieldset>

        {draft.decision === "decline" ? (
          <div className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor={fieldId("reason")}>{t.requests.reasonLabel}</Label>
              <NativeSelect
                id={fieldId("reason")}
                value={draft.reason}
                onChange={(event) => change({ reason: event.target.value as Draft["reason"] })}
                aria-invalid={errors.reason ? true : undefined}
                aria-describedby={describedBy("reason")}
              >
                <option value="">{t.requests.chooseReason}</option>
                {DeclineReasonSchema.options.map((reason) => (
                  <option key={reason} value={reason}>
                    {t.agreement.reasons[reason]}
                  </option>
                ))}
              </NativeSelect>
              {fieldError("reason")}
            </div>
            <div className="space-y-2">
              <Label htmlFor={fieldId("note")}>{t.requests.noteLabel}</Label>
              <Textarea
                id={fieldId("note")}
                value={draft.note}
                onChange={(event) => change({ note: event.target.value })}
                aria-invalid={errors.note ? true : undefined}
                aria-describedby={describedBy("note", `${fieldId("note")}-hint`)}
              />
              <p id={`${fieldId("note")}-hint`} className="text-muted-foreground text-sm">
                {t.requests.noteHint} {t.dispatch.count(codePointLength(draft.note.trim()), DECLINE_NOTE_MAX)}
              </p>
              {fieldError("note")}
            </div>
          </div>
        ) : null}

        {draft.decision === "counterpropose" ? (
          <div className="space-y-5">
            <fieldset className="space-y-3">
              <legend className="text-sm font-medium">{t.requests.windowLegend}</legend>
              <div className="grid gap-5 sm:grid-cols-2">
                {(["start", "end"] as const).map((field) => (
                  <div key={field} className="space-y-2">
                    <Label htmlFor={fieldId(field)}>{t.requests[field]}</Label>
                    <Input
                      id={fieldId(field)}
                      type="datetime-local"
                      value={draft[field]}
                      onChange={(event) => change({ [field]: event.target.value })}
                      aria-invalid={errors[field] ? true : undefined}
                      aria-describedby={describedBy(field)}
                    />
                    {fieldError(field)}
                  </div>
                ))}
              </div>
            </fieldset>
            <div className="space-y-2">
              <Label htmlFor={fieldId("terms")}>{t.requests.termsLabel}</Label>
              <Textarea
                id={fieldId("terms")}
                value={draft.terms}
                onChange={(event) => change({ terms: event.target.value })}
                aria-invalid={errors.terms ? true : undefined}
                aria-describedby={describedBy("terms", `${fieldId("terms")}-hint`)}
              />
              <p id={`${fieldId("terms")}-hint`} className="text-muted-foreground text-sm">
                {t.requests.termsHint} {t.dispatch.count(codePointLength(draft.terms.trim()), TERMS_MAX)}
              </p>
              {fieldError("terms")}
            </div>
            <div className="space-y-2">
              <Label htmlFor={fieldId("cost")}>{t.requests.costLabel}</Label>
              <Input
                id={fieldId("cost")}
                inputMode="decimal"
                value={draft.cost}
                onChange={(event) => change({ cost: event.target.value })}
                aria-invalid={errors.cost ? true : undefined}
                aria-describedby={describedBy("cost", `${fieldId("cost")}-hint`)}
                className="max-w-48"
              />
              <p id={`${fieldId("cost")}-hint`} className="text-muted-foreground text-sm">
                {t.requests.costHint}
              </p>
              {fieldError("cost")}
            </div>
          </div>
        ) : null}
      </fieldset>

      {conflict ? (
        <Alert variant="destructive">
          <TriangleAlert aria-hidden />
          <AlertTitle>
            {conflict.code === "INVALID_TRANSITION"
              ? t.requests.errors.notAwaitingTitle
              : t.requests.errors.conflictTitle}
          </AlertTitle>
          <AlertDescription>
            <p>
              {conflict.code === "INVALID_TRANSITION"
                ? t.requests.errors.notAwaiting(
                    interventionStateText(String(conflict.extensions["currentState"] ?? "")),
                  )
                : t.requests.errors.conflictBody}
            </p>
            {conflict.correlationId ? (
              <p className="text-xs opacity-80">{t.common.reference(conflict.correlationId)}</p>
            ) : null}
            <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => void reload()}>
              <RefreshCw aria-hidden />
              {t.requests.reload}
            </Button>
          </AlertDescription>
        </Alert>
      ) : failure ? (
        <ErrorState error={failure} />
      ) : null}

      <SubmitButton pending={mutation.isPending} pendingLabel={t.requests.sending}>
        {t.requests.send}
      </SubmitButton>
    </form>
  );
}

/** What a version is to the contractor: the one to answer, their own counterproposal, or the agreed terms. */
function versionRole(request: Assignment, proposal: Proposal): string | null {
  if (proposal.proposalVersion === request.awaitingResponseTo) return t.requests.toAnswer;
  if (proposal.proposalVersion === request.agreedProposalVersion) return t.requests.agreed;
  if (proposal.authorRole === "contractor") return t.requests.yourCounter;
  return null;
}

/**
 * US-07-02: one request, as its contractor sees it. The work (area, category, urgency) and the versions of the terms
 * sent to them, never the issue, its report or a resident; where it stands and the booking; and, while it awaits
 * their answer, the response form.
 */
export function RequestPage({ interventionId }: { interventionId: string }) {
  const { dispatch } = useServices();
  const { data: request } = useSuspenseQuery(assignmentQuery(dispatch, interventionId));
  const [sent, setSent] = useState<ResponseDecision | null>(null);
  const awaiting = request.awaitingResponseTo !== null;

  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-4 -ml-2">
        <Link to="/requests">
          <ArrowLeft aria-hidden />
          {t.requests.backToRequests}
        </Link>
      </Button>
      <PageHeader title={request.work.areaLabel} subtitle={request.contractor.displayName} />

      <div className="space-y-6">
        <Card>
          <CardHeader>
            <h2 className="text-base font-semibold">{t.requests.work}</h2>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-3 text-sm sm:grid-cols-[auto_1fr] sm:gap-x-6">
              <dt className="text-muted-foreground">{t.requests.status}</dt>
              <dd className="flex flex-wrap items-center gap-2">
                {awaiting ? <AwaitingBadge /> : <Badge variant="outline">{interventionStateText(request.state)}</Badge>}
              </dd>
              <dt className="text-muted-foreground">{t.requests.area}</dt>
              <dd>{request.work.areaLabel}</dd>
              <dt className="text-muted-foreground">{t.requests.category}</dt>
              <dd>{request.work.category ? categoryText(request.work.category) : t.requests.undecided}</dd>
              <dt className="text-muted-foreground">{t.requests.urgency}</dt>
              <dd>
                {request.work.urgency
                  ? (t.issues.urgency[request.work.urgency as keyof typeof t.issues.urgency] ?? request.work.urgency)
                  : t.requests.undecided}
              </dd>
              <dt className="text-muted-foreground">{t.requests.booking}</dt>
              <dd className="flex flex-wrap items-center gap-2">
                {request.booking ? (
                  <>
                    <BookingStateBadge state={request.booking.state} />
                    <span>{windowText(request.booking.window)}</span>
                  </>
                ) : (
                  t.requests.noBooking
                )}
              </dd>
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <h2 className="text-base font-semibold">{t.requests.terms}</h2>
          </CardHeader>
          <CardContent>
            <ol className="space-y-4">
              {[...request.proposals].reverse().map((proposal) => {
                const role = versionRole(request, proposal);
                return (
                  <li key={proposal.proposalVersion} className="space-y-2 rounded-md border p-3">
                    <h3 className="text-sm font-medium">
                      {t.requests.versionTitle(proposal.proposalVersion)}
                      {role ? <span className="text-muted-foreground font-normal">{` · ${role}`}</span> : null}
                    </h3>
                    <dl className="grid gap-2 text-sm sm:grid-cols-[auto_1fr] sm:gap-x-6">
                      <dt className="text-muted-foreground">{t.requests.workDescription}</dt>
                      <dd className="break-words whitespace-pre-wrap">{proposal.scopeExtract}</dd>
                      <dt className="text-muted-foreground">{t.requests.window}</dt>
                      <dd>{windowText(proposal.window)}</dd>
                      <dt className="text-muted-foreground">{t.requests.terms}</dt>
                      <dd className="break-words whitespace-pre-wrap">{proposal.terms}</dd>
                      {proposal.proposedCost ? (
                        <>
                          <dt className="text-muted-foreground">{t.requests.cost}</dt>
                          <dd>{t.agreement.cost(proposal.proposedCost.amount, proposal.proposedCost.currency)}</dd>
                        </>
                      ) : null}
                    </dl>
                  </li>
                );
              })}
            </ol>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-4">
            {sent ? (
              <p role="status" className="flex items-center gap-2 text-sm">
                <CircleCheck className="size-4" aria-hidden />
                {t.requests.sent[sent]}
              </p>
            ) : null}
            {awaiting ? (
              <ResponseForm request={request} onSent={setSent} />
            ) : sent ? null : (
              <p className="text-muted-foreground text-sm">{t.requests.notAwaiting}</p>
            )}
          </CardContent>
        </Card>

        <ContractorWork request={request} />
      </div>
    </>
  );
}
