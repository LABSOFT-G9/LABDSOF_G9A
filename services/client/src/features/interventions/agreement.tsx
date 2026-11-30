import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Clock, FilePen, RefreshCw, Send, TriangleAlert } from "lucide-react";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { useServices } from "@/app/context";
import { type Intervention, type Proposal, SCOPE_MAX, TERMS_MAX } from "@/contracts/dispatch";
import { codePointLength } from "@/contracts/issue";
import { approveProposalMutation, changeTermsMutation, interventionKeys } from "@/features/interventions/api";
import { BookingStateBadge } from "@/features/interventions/booking-panel";
import { ChangeContractor } from "@/features/interventions/contractor-selection";
import {
  interventionStateText,
  isNotCurrent,
  serverFieldErrors,
  TERMS_SERVER_FIELDS,
  type TermsField,
  termsMessage,
  type TermsValues,
  validateTerms,
  windowText,
} from "@/features/interventions/form-helpers";
import { toLocalInput } from "@/features/interventions/window-input";
import { ErrorState } from "@/shared/components/error-state";
import { SubmitButton } from "@/shared/components/submit-button";
import { t } from "@/shared/i18n";
import { type ApiError, isApiError } from "@/shared/lib/errors";
import { timeAgo } from "@/shared/lib/format";
import { randomId } from "@/shared/lib/id";
import { Alert, AlertDescription, AlertTitle } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import { Separator } from "@/shared/ui/separator";
import { Textarea } from "@/shared/ui/textarea";

/*
 * US-07-02, the administrator's side: approving a request sends it to the contractor; their answer (accept, decline,
 * other terms) comes back here. Approval, the contractor's response and the booking are three separate things, so
 * they are shown as three separate rows: an approval is not an acceptance, and an acceptance is not a booking.
 */

const reasonText = (code: string) => t.agreement.reasons[code] ?? code;

/** Every version of the terms, oldest first. A booking-only answer has only the current one. */
const allProposals = (intervention: Intervention): readonly Proposal[] =>
  intervention.proposals ?? (intervention.proposal ? [intervention.proposal] : []);

/** The latest answer the contractor gave, and the version it answered. */
function lastResponse(proposals: readonly Proposal[]) {
  for (let i = proposals.length - 1; i >= 0; i--) {
    const proposal = proposals[i]!;
    if (proposal.response) return { proposal, response: proposal.response };
  }
  return null;
}

/** The three rows: approval, the contractor's response and the booking, each in its own words. */
function AgreementStatus({ intervention, now }: { intervention: Intervention; now: Date }) {
  const proposals = allProposals(intervention);
  const approved = proposals.find((p) => p.proposalVersion === intervention.approvedProposalVersion);
  const answer = lastResponse(proposals);
  const awaiting = intervention.state === "sent" && approved?.approvedAt;

  let response: React.ReactNode = t.agreement.notSent;
  if (awaiting) {
    response = (
      <span className="flex flex-wrap items-center gap-2 font-medium">
        <Clock className="size-4" aria-hidden />
        {t.agreement.awaiting(timeAgo(approved.approvedAt!, now))}
      </span>
    );
  } else if (answer) {
    const when = timeAgo(answer.response.respondedAt, now);
    response =
      answer.response.decision === "accept"
        ? t.agreement.accepted(when)
        : answer.response.decision === "decline"
          ? t.agreement.declined(when)
          : t.agreement.counterproposed(answer.response.counterProposalVersion ?? 0, when);
  }

  return (
    <section aria-label={t.agreement.statusTitle} className="space-y-2">
      <h3 className="text-sm font-medium">{t.agreement.statusTitle}</h3>
      <dl className="grid gap-3 text-sm sm:grid-cols-[auto_1fr] sm:gap-x-6">
        <dt className="text-muted-foreground">{t.agreement.approval}</dt>
        <dd>
          {approved?.approvedAt
            ? t.agreement.approvedOn(approved.proposalVersion, timeAgo(approved.approvedAt, now))
            : t.agreement.notApproved}
        </dd>
        <dt className="text-muted-foreground">{t.agreement.response}</dt>
        <dd>{response}</dd>
        <dt className="text-muted-foreground">{t.agreement.booking}</dt>
        <dd>
          {intervention.booking ? (
            <BookingStateBadge state={intervention.booking.state} />
          ) : (
            <span className="text-muted-foreground">{t.agreement.noBookingYet}</span>
          )}
        </dd>
      </dl>
    </section>
  );
}

/** One version of the terms: who wrote it, the work, the window, the terms and any price. */
function ProposalDetails({ proposal, showScope = true }: { proposal: Proposal; showScope?: boolean }) {
  return (
    <dl className="grid gap-3 text-sm sm:grid-cols-[auto_1fr] sm:gap-x-6">
      {showScope ? (
        <>
          <dt className="text-muted-foreground">{t.dispatch.scopeLabel}</dt>
          <dd className="break-words whitespace-pre-wrap">{proposal.scopeExtract}</dd>
        </>
      ) : null}
      <dt className="text-muted-foreground">{t.dispatch.windowLabel}</dt>
      <dd>{windowText(proposal.window)}</dd>
      <dt className="text-muted-foreground">{t.dispatch.termsLabel}</dt>
      <dd className="break-words whitespace-pre-wrap">{proposal.terms}</dd>
      {proposal.proposedCost ? (
        <>
          <dt className="text-muted-foreground">{t.agreement.costLabel}</dt>
          <dd>{t.agreement.cost(proposal.proposedCost.amount, proposal.proposedCost.currency)}</dd>
        </>
      ) : null}
    </dl>
  );
}

const versionHeading = (proposal: Proposal) =>
  [t.agreement.versionLabel(proposal.proposalVersion), t.agreement.authors[proposal.authorRole ?? "administrator"]]
    .filter(Boolean)
    .join(" · ");

/** A failed approval or change, explained; a conflict or a stale version offers to reload. */
function CommandFailure({ error, onReload }: { error: ApiError; onReload: () => void }) {
  const code = error.code;
  const state = interventionStateText(String(error.extensions["currentState"] ?? ""));
  const [title, body, reload] =
    code === "CONTRACTOR_HAS_NO_ACCOUNT"
      ? [t.agreement.errors.noAccountTitle, t.agreement.errors.noAccountBody, false]
      : code === "CONTRACTOR_NOT_ELIGIBLE"
        ? [t.agreement.errors.notEligibleTitle, t.agreement.errors.notEligibleBody, false]
        : code === "VERSION_CONFLICT"
          ? [t.agreement.errors.conflictTitle, t.agreement.errors.conflictBody, true]
          : code === "INVALID_TRANSITION"
            ? [t.agreement.errors.notAllowedTitle, t.agreement.errors.notAllowed(state), true]
            : [t.agreement.errors.notCurrentTitle, t.agreement.errors.notCurrentBody, true];
  return (
    <Alert variant="destructive">
      <TriangleAlert aria-hidden />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>
        <p>{body}</p>
        {error.correlationId ? <p className="text-xs opacity-80">{t.common.reference(error.correlationId)}</p> : null}
        {reload ? (
          <Button type="button" variant="outline" size="sm" className="mt-2" onClick={onReload}>
            <RefreshCw aria-hidden />
            {t.agreement.reload}
          </Button>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}

/** Errors the agreement commands explain themselves; anything else is a generic failure. */
const isExplained = (error: unknown): error is ApiError =>
  isApiError(error, 422) || isApiError(error, 409) || isNotCurrent(error);

/** Approve the current version: sends the administrator's terms, or agrees the contractor's own. */
function ApproveAction({
  intervention,
  proposal,
  onDone,
}: {
  intervention: Intervention;
  proposal: Proposal;
  onDone: (notice: string) => void;
}) {
  const { dispatch } = useServices();
  const queryClient = useQueryClient();
  const mutation = useMutation(
    approveProposalMutation(dispatch, queryClient, intervention.issueId, intervention.interventionId),
  );
  const idempotencyKey = useRef<string | null>(null);
  const hintId = useId();
  const counter = proposal.authorRole === "contractor";

  function approve(event: FormEvent) {
    event.preventDefault();
    idempotencyKey.current ??= randomId();
    mutation.mutate(
      {
        version: intervention.version,
        proposalVersion: proposal.proposalVersion,
        idempotencyKey: idempotencyKey.current,
      },
      {
        onSuccess: (answer) => {
          idempotencyKey.current = null;
          onDone(answer.state === "scheduling_pending" ? t.agreement.agreedNotice : t.agreement.sentNotice);
        },
      },
    );
  }

  async function reload() {
    idempotencyKey.current = null;
    mutation.reset();
    await queryClient.invalidateQueries({ queryKey: interventionKeys.forIssue(intervention.issueId) });
  }

  return (
    <form
      onSubmit={approve}
      className="space-y-3"
      aria-label={counter ? t.agreement.approveCounter : t.agreement.approveAndSend}
    >
      <p id={hintId} className="text-muted-foreground text-sm">
        {counter ? t.agreement.approveCounterHint : t.agreement.approveHint(proposal.proposalVersion)}
      </p>
      {mutation.isError ? (
        isExplained(mutation.error) ? (
          <CommandFailure error={mutation.error} onReload={() => void reload()} />
        ) : (
          <ErrorState error={mutation.error} />
        )
      ) : null}
      <SubmitButton pending={mutation.isPending} pendingLabel={t.agreement.approving} aria-describedby={hintId}>
        <Send aria-hidden />
        {counter ? t.agreement.approveCounter : t.agreement.approveAndSend}
      </SubmitButton>
    </form>
  );
}

/**
 * New terms for the request: a new version, which needs approval again. Starts from the current terms; a window that
 * has already started is left empty, to be given again. Saved against the version it was opened on.
 */
function ChangeTermsForm({
  intervention,
  proposal,
  onDone,
  onCancel,
}: {
  intervention: Intervention;
  proposal: Proposal;
  onDone: () => void;
  onCancel: () => void;
}) {
  const { dispatch, clock } = useServices();
  const queryClient = useQueryClient();
  const mutation = useMutation(
    changeTermsMutation(dispatch, queryClient, intervention.issueId, intervention.interventionId),
  );
  const id = useId();
  const [values, setValues] = useState<TermsValues>(() => {
    const future = Date.parse(proposal.window.start) > clock.now().getTime();
    return {
      scope: proposal.scopeExtract,
      start: future ? toLocalInput(proposal.window.start) : "",
      end: future ? toLocalInput(proposal.window.end) : "",
      terms: proposal.authorRole === "contractor" ? "" : proposal.terms,
    };
  });
  const [errors, setErrors] = useState<Partial<Record<TermsField, string>>>({});
  const [basis, setBasis] = useState(intervention.version);
  const idempotencyKey = useRef<string | null>(null);
  const fields: readonly TermsField[] = ["scope", "start", "end", "terms"];
  const fieldId = (field: TermsField) => `${id}-${field}`;
  const focusFirst = (next: Partial<Record<TermsField, string>>) => {
    const first = fields.find((field) => next[field]);
    if (first) document.getElementById(fieldId(first))?.focus();
  };

  function change(patch: Partial<TermsValues>) {
    if (mutation.isPending) return;
    idempotencyKey.current = null;
    if (!isApiError(mutation.error, 409)) mutation.reset();
    setValues((current) => ({ ...current, ...patch }));
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const { errors: next, window } = validateTerms(values, clock.now());
    if (Object.keys(next).length > 0 || !window) {
      setErrors(next);
      focusFirst(next);
      return;
    }
    setErrors({});
    idempotencyKey.current ??= randomId();
    mutation.mutate(
      {
        version: basis,
        terms: { scopeExtract: values.scope.trim(), window, terms: values.terms.trim() },
        idempotencyKey: idempotencyKey.current,
      },
      {
        onSuccess: () => {
          idempotencyKey.current = null;
          onDone();
        },
        onError: (error) => {
          const found = serverFieldErrors(error, TERMS_SERVER_FIELDS, termsMessage);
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
    await queryClient.invalidateQueries({ queryKey: interventionKeys.forIssue(intervention.issueId) });
    const latest = queryClient
      .getQueryData<{ items: Intervention[] }>(interventionKeys.forIssue(intervention.issueId))
      ?.items.find((i) => i.interventionId === intervention.interventionId);
    if (latest) setBasis(latest.version);
  }

  const failure =
    mutation.isError && !serverFieldErrors(mutation.error, TERMS_SERVER_FIELDS, termsMessage) ? mutation.error : null;
  const describedBy = (field: TermsField, ...extra: string[]) =>
    [...extra, errors[field] ? `${fieldId(field)}-error` : null].filter(Boolean).join(" ") || undefined;
  const fieldError = (field: TermsField) =>
    errors[field] ? (
      <p id={`${fieldId(field)}-error`} className="text-destructive text-sm">
        {errors[field]}
      </p>
    ) : null;

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5" aria-label={t.agreement.changeTerms}>
      <p className="text-muted-foreground text-sm">{t.agreement.changeTermsHint}</p>
      {Object.keys(errors).length > 0 ? (
        <p role="alert" className="text-destructive text-sm font-medium">
          {t.dispatch.errors.summary}
        </p>
      ) : null}
      <fieldset disabled={mutation.isPending} className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor={fieldId("scope")}>{t.dispatch.scopeLabel}</Label>
          <Textarea
            id={fieldId("scope")}
            value={values.scope}
            onChange={(event) => change({ scope: event.target.value })}
            aria-invalid={errors.scope ? true : undefined}
            aria-describedby={describedBy("scope", `${fieldId("scope")}-count`)}
          />
          <p id={`${fieldId("scope")}-count`} className="text-muted-foreground text-sm">
            {t.dispatch.count(codePointLength(values.scope.trim()), SCOPE_MAX)}
          </p>
          {fieldError("scope")}
        </div>
        <fieldset className="space-y-3">
          <legend className="text-sm font-medium">{t.dispatch.windowTitle}</legend>
          <div className="grid gap-5 sm:grid-cols-2">
            {(["start", "end"] as const).map((field) => (
              <div key={field} className="space-y-2">
                <Label htmlFor={fieldId(field)}>{t.dispatch[field]}</Label>
                <Input
                  id={fieldId(field)}
                  type="datetime-local"
                  value={values[field]}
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
          <Label htmlFor={fieldId("terms")}>{t.dispatch.termsLabel}</Label>
          <Textarea
            id={fieldId("terms")}
            value={values.terms}
            onChange={(event) => change({ terms: event.target.value })}
            aria-invalid={errors.terms ? true : undefined}
            aria-describedby={describedBy("terms", `${fieldId("terms")}-count`)}
          />
          <p id={`${fieldId("terms")}-count`} className="text-muted-foreground text-sm">
            {t.dispatch.count(codePointLength(values.terms.trim()), TERMS_MAX)}
          </p>
          {fieldError("terms")}
        </div>
      </fieldset>
      {failure ? (
        isExplained(failure) ? (
          <CommandFailure error={failure} onReload={() => void reload()} />
        ) : (
          <ErrorState error={failure} />
        )
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton pending={mutation.isPending} pendingLabel={t.agreement.savingTerms}>
          {t.agreement.saveTerms}
        </SubmitButton>
        <Button type="button" variant="ghost" onClick={onCancel} disabled={mutation.isPending}>
          {t.agreement.cancel}
        </Button>
      </div>
    </form>
  );
}

/** The versions before the current one, newest first, each with its approval and the contractor's answer. */
function History({ proposals, now }: { proposals: readonly Proposal[]; now: Date }) {
  if (proposals.length === 0) return null;
  return (
    <section className="space-y-3" aria-label={t.agreement.history}>
      <h3 className="text-sm font-medium">{t.agreement.history}</h3>
      <ol className="space-y-4">
        {[...proposals].reverse().map((proposal) => (
          <li key={proposal.proposalVersion} className="space-y-2 rounded-md border p-3">
            <p className="text-sm font-medium">
              {versionHeading(proposal)}
              {proposal.approvedAt ? (
                <span className="text-muted-foreground font-normal">
                  {" · "}
                  {t.agreement.approvedAt(timeAgo(proposal.approvedAt, now))}
                </span>
              ) : null}
            </p>
            <ProposalDetails proposal={proposal} showScope={false} />
            {proposal.response ? (
              <p className="text-sm">
                <span className="text-muted-foreground">{t.agreement.response}: </span>
                {proposal.response.decision === "accept"
                  ? t.agreement.accepted(timeAgo(proposal.response.respondedAt, now))
                  : proposal.response.decision === "decline"
                    ? t.agreement.declined(timeAgo(proposal.response.respondedAt, now))
                    : t.agreement.counterproposed(
                        proposal.response.counterProposalVersion ?? 0,
                        timeAgo(proposal.response.respondedAt, now),
                      )}
                {proposal.response.reasonCode ? ` · ${reasonText(proposal.response.reasonCode)}` : null}
              </p>
            ) : null}
            {proposal.response?.note ? (
              <p className="text-sm break-words whitespace-pre-wrap">{proposal.response.note}</p>
            ) : null}
          </li>
        ))}
      </ol>
    </section>
  );
}

/**
 * US-07: a request awaiting approval or sent to the contractor. The three status rows; the current terms (a
 * contractor's counterproposal beside the version it answers); approving; new terms; while it was never sent,
 * another contractor; and the earlier versions.
 */
export function AgreementView({
  intervention,
  onNotice,
}: {
  intervention: Intervention;
  onNotice: (notice: string) => void;
}) {
  const { clock } = useServices();
  const [changingTerms, setChangingTerms] = useState(false);
  const termsButton = useRef<HTMLButtonElement>(null);
  const wasChanging = useRef(false);
  useEffect(() => {
    if (wasChanging.current && !changingTerms) termsButton.current?.focus();
    wasChanging.current = changingTerms;
  }, [changingTerms]);

  const now = clock.now();
  const proposals = allProposals(intervention);
  const current = intervention.proposal ?? proposals[proposals.length - 1];
  if (!current) return null;
  const neverSent = proposals.every((p) => !p.approvedAt);
  const counter = current.authorRole === "contractor" && intervention.state === "awaiting_approval";
  const answered = counter
    ? proposals.find((p) => p.response?.counterProposalVersion === current.proposalVersion)
    : undefined;
  const earlier = proposals.filter((p) => p.proposalVersion !== current.proposalVersion && p !== answered);
  const title =
    intervention.state === "sent" ? t.agreement.sentTitle : counter ? t.agreement.counterTitle : t.agreement.draftTitle;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        <Badge variant="outline">{interventionStateText(intervention.state)}</Badge>
      </div>

      <AgreementStatus intervention={intervention} now={now} />
      <Separator />

      <section className="space-y-3" aria-label={versionHeading(current)}>
        <h3 className="text-sm font-medium">{versionHeading(current)}</h3>
        <dl className="grid gap-3 text-sm sm:grid-cols-[auto_1fr] sm:gap-x-6">
          <dt className="text-muted-foreground">{t.dispatch.contractorLabel}</dt>
          <dd className="flex flex-wrap items-center gap-2">
            {intervention.contractor.displayName}
            {intervention.contractor.synthetic ? <Badge variant="outline">{t.dispatch.synthetic}</Badge> : null}
          </dd>
        </dl>
        <ProposalDetails proposal={current} />
        {answered ? (
          <div className="bg-muted/40 space-y-2 rounded-md p-3">
            <p className="text-muted-foreground text-sm">{t.agreement.answeredLabel(answered.proposalVersion)}</p>
            <ProposalDetails proposal={answered} showScope={false} />
          </div>
        ) : null}
      </section>

      {changingTerms ? (
        <>
          <Separator />
          <ChangeTermsForm
            intervention={intervention}
            proposal={current}
            onDone={() => {
              onNotice(t.agreement.termsChanged);
              setChangingTerms(false);
            }}
            onCancel={() => setChangingTerms(false)}
          />
        </>
      ) : (
        <div className="space-y-4">
          {intervention.state === "awaiting_approval" ? (
            <ApproveAction intervention={intervention} proposal={current} onDone={onNotice} />
          ) : null}
          <div className="flex flex-wrap items-start gap-3">
            <Button ref={termsButton} type="button" variant="outline" size="sm" onClick={() => setChangingTerms(true)}>
              <FilePen aria-hidden />
              {counter ? t.agreement.proposeOther : t.agreement.changeTerms}
            </Button>
            {neverSent && intervention.state === "awaiting_approval" ? (
              <ChangeContractor intervention={intervention} onChanged={() => onNotice(t.dispatch.contractorChanged)} />
            ) : null}
          </div>
        </div>
      )}

      {earlier.length > 0 ? (
        <>
          <Separator />
          <History proposals={earlier} now={now} />
        </>
      ) : null}
    </div>
  );
}
