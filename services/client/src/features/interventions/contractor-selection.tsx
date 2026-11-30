import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleCheck, CircleHelp, Info, RefreshCw, TriangleAlert, UserRoundPen } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { useServices } from "@/app/context";
import {
  type EligibilityCriteria,
  type EligibleContractor,
  type EligibleContractors,
  type Intervention,
  SCOPE_MAX,
  SCOPE_MIN,
  TERMS_MAX,
  TERMS_MIN,
  textViolation,
} from "@/contracts/dispatch";
import { codePointLength, FieldViolationsSchema, type Issue, type IssueCategory } from "@/contracts/issue";
import {
  activeIntervention,
  createInterventionMutation,
  eligibleContractorsQuery,
  interventionKeys,
  issueInterventionsQuery,
  replaceContractorMutation,
} from "@/features/interventions/api";
import { fromLocalInput } from "@/features/interventions/window-input";
import { ErrorState } from "@/shared/components/error-state";
import { SubmitButton } from "@/shared/components/submit-button";
import { t } from "@/shared/i18n";
import { isApiError } from "@/shared/lib/errors";
import { formatDateTime, timeAgo } from "@/shared/lib/format";
import { randomId } from "@/shared/lib/id";
import { Alert, AlertDescription, AlertTitle } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card, CardContent, CardHeader } from "@/shared/ui/card";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import { Separator } from "@/shared/ui/separator";
import { Skeleton } from "@/shared/ui/skeleton";
import { Textarea } from "@/shared/ui/textarea";

/*
 * US-06-02: the administrator's view of the contractors Dispatch finds eligible for a triaged issue, with the criteria
 * used and what the catalogue does not know, and the draft request form. Saving a draft sends nothing (US-07 sends it
 * once approved). While the draft awaits approval, its contractor can be replaced, against the version on screen.
 */

const categoryText = (category: string) => t.issues.categories[category as IssueCategory] ?? category;
const issueStateText = (state: string) => t.issues.states[state as keyof typeof t.issues.states] ?? state;
const interventionStateText = (state: string) =>
  t.booking.interventionStates[state as keyof typeof t.booking.interventionStates] ?? state;

function matchedText(code: string): string {
  if (code.startsWith("specialisation:")) return t.dispatch.matchedSpecialisation(categoryText(code.slice(15)));
  return t.dispatch.matched[code] ?? code;
}

const windowText = ({ start, end }: { start: string; end: string }) =>
  `${formatDateTime(start)} – ${formatDateTime(end)}`;

/** Field errors as Dispatch reports them (`400`, `errors: [{field, reason}]`), in the form's names. */
function serverFieldErrors<F extends string>(
  error: unknown,
  fields: Readonly<Record<string, F>>,
  message: (field: F, reason: string) => string,
): Partial<Record<F, string>> | null {
  if (!isApiError(error, 400)) return null;
  const violations = FieldViolationsSchema.safeParse(error.extensions["errors"]);
  if (!violations.success) return null;
  const errors: Partial<Record<F, string>> = {};
  for (const { field, reason } of violations.data) {
    const mine = fields[field];
    if (mine) errors[mine] ??= message(mine, reason);
  }
  return Object.keys(errors).length > 0 ? errors : null;
}

const isNotEligible = (error: unknown) =>
  isApiError(error, 400) &&
  FieldViolationsSchema.safeParse(error.extensions["errors"]).data?.some(
    (v) => v.field === "contractorId" && v.reason === "not_eligible",
  ) === true;

/** What every listed contractor meets, and the order: so the list and an empty list explain themselves. */
function CriteriaSummary({ criteria }: { criteria: EligibilityCriteria }) {
  const rules = criteria.eligibility.map((code) =>
    code === "specialisation" && criteria.category
      ? t.dispatch.matchedSpecialisation(categoryText(criteria.category))
      : (t.dispatch.eligibility[code] ?? code),
  );
  return (
    <section className="space-y-2" aria-label={t.dispatch.criteriaTitle}>
      <h3 className="text-sm font-medium">{t.dispatch.criteriaTitle}</h3>
      <dl className="grid gap-2 text-sm sm:grid-cols-[auto_1fr] sm:gap-x-6">
        <dt className="text-muted-foreground">{t.dispatch.eligibleBecause}</dt>
        <dd>{rules.join(" · ")}</dd>
        <dt className="text-muted-foreground">{t.dispatch.orderLabel}</dt>
        <dd>{t.dispatch.order(criteria.order.map((field) => t.dispatch.orderFields[field] ?? field))}</dd>
      </dl>
    </section>
  );
}

/** The contractors as one radio group: name, synthetic mark, why each is listed and what is not known. */
function ContractorChoices({
  id,
  contractors,
  value,
  onChange,
  error,
}: {
  id: string;
  contractors: readonly EligibleContractor[];
  value: string;
  onChange: (contractorId: string) => void;
  error?: string | undefined;
}) {
  const errorId = `${id}-error`;
  return (
    <fieldset
      id={id}
      tabIndex={-1}
      className="space-y-3"
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? errorId : undefined}
    >
      <legend className="mb-2 text-sm font-medium">{t.dispatch.contractorLabel}</legend>
      <ul className="space-y-3">
        {contractors.map((contractor) => {
          const optionId = `${id}-${contractor.contractorId}`;
          const detailsId = `${optionId}-details`;
          return (
            <li key={contractor.contractorId} className="has-[:checked]:border-primary rounded-md border p-3">
              <div className="flex items-start gap-3">
                <input
                  id={optionId}
                  type="radio"
                  name={id}
                  value={contractor.contractorId}
                  checked={value === contractor.contractorId}
                  onChange={() => onChange(contractor.contractorId)}
                  aria-describedby={detailsId}
                  className="accent-primary mt-1 size-4"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <Label htmlFor={optionId} className="flex flex-wrap items-center gap-2">
                    {contractor.displayName}
                    {contractor.synthetic ? <Badge variant="outline">{t.dispatch.synthetic}</Badge> : null}
                  </Label>
                  <dl
                    id={detailsId}
                    className="text-muted-foreground grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]"
                  >
                    <dt>{t.dispatch.specialisationsLabel}</dt>
                    <dd>{contractor.specialisations.map(categoryText).join(", ")}</dd>
                    <dt>{t.dispatch.meetsLabel}</dt>
                    <dd>{contractor.matched.map(matchedText).join(", ")}</dd>
                    {contractor.unknown.length > 0 ? (
                      <>
                        <dt className="flex items-center gap-1">
                          <CircleHelp className="size-3.5" aria-hidden />
                          {t.dispatch.unknownLabel}
                        </dt>
                        <dd>
                          {contractor.unknown.map((code) => t.dispatch.unknown[code] ?? code).join(", ")}.{" "}
                          {t.dispatch.unknownHint}
                        </dd>
                      </>
                    ) : null}
                  </dl>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {error ? (
        <p id={errorId} className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

/**
 * Loads the eligible contractors and renders `children` with them. A `404` means Dispatch has not received the issue
 * yet (its projection of Issue's events lags behind): said as such, with a retry, not as a failure.
 */
function WithEligibleContractors({
  issueId,
  children,
}: {
  issueId: string;
  children: (result: EligibleContractors) => ReactNode;
}) {
  const { dispatch } = useServices();
  const query = useQuery(eligibleContractorsQuery(dispatch, issueId));
  if (query.isPending) {
    return (
      <div role="status" className="space-y-2">
        <span className="sr-only">{t.common.loading}</span>
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
      </div>
    );
  }
  if (query.isError) {
    if (isApiError(query.error, 404)) {
      return (
        <Alert role="status">
          <Info aria-hidden />
          <AlertTitle>{t.dispatch.unknownToDispatchTitle}</AlertTitle>
          <AlertDescription>
            <p>{t.dispatch.unknownToDispatch}</p>
            <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => void query.refetch()}>
              <RefreshCw aria-hidden />
              {t.common.retry}
            </Button>
          </AlertDescription>
        </Alert>
      );
    }
    return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  }
  return <>{children(query.data)}</>;
}

/** Why there is nothing to choose from: no decided category, or no contractor meets the rules. Nothing is created. */
function NoEligibleContractor({ criteria }: { criteria: EligibilityCriteria }) {
  return (
    <Alert role="status">
      <Info aria-hidden />
      <AlertTitle>{t.dispatch.noneTitle}</AlertTitle>
      <AlertDescription>
        {criteria.category ? t.dispatch.noneForCategory(categoryText(criteria.category)) : t.dispatch.noneNoCategory}
      </AlertDescription>
    </Alert>
  );
}

const DRAFT_FIELDS = ["contractor", "scope", "start", "end", "terms"] as const;
type DraftField = (typeof DRAFT_FIELDS)[number];
type DraftErrors = Partial<Record<DraftField, string>>;

interface DraftValues {
  readonly contractorId: string;
  readonly scope: string;
  readonly start: string;
  readonly end: string;
  readonly terms: string;
}

const DRAFT_SERVER_FIELDS: Record<string, DraftField> = {
  contractorId: "contractor",
  scopeExtract: "scope",
  "window.start": "start",
  "window.end": "end",
  terms: "terms",
};

const draftMessage = (field: DraftField, reason: string) =>
  t.dispatch.errors[field][reason] ?? t.dispatch.errors.unknown;

/** The same checks as Dispatch's `InterventionDrafting.validate`, so most mistakes are explained before sending. */
function validateDraft(values: DraftValues, now: Date) {
  const errors: DraftErrors = {};
  if (!values.contractorId) errors.contractor = draftMessage("contractor", "required");
  const scope = textViolation(values.scope, SCOPE_MIN, SCOPE_MAX);
  if (scope) errors.scope = draftMessage("scope", scope);
  const start = fromLocalInput(values.start);
  const end = fromLocalInput(values.end);
  if (!values.start) errors.start = draftMessage("start", "required");
  else if (!start) errors.start = draftMessage("start", "invalid_format");
  else if (Date.parse(start) <= now.getTime()) errors.start = draftMessage("start", "not_in_future");
  if (!values.end) errors.end = draftMessage("end", "required");
  else if (!end) errors.end = draftMessage("end", "invalid_format");
  else if (start && Date.parse(end) <= Date.parse(start)) errors.end = draftMessage("end", "not_after_start");
  const terms = textViolation(values.terms, TERMS_MIN, TERMS_MAX);
  if (terms) errors.terms = draftMessage("terms", terms);
  return { errors, window: start && end ? { start, end } : null };
}

/** A new draft request: choose a contractor, describe the work, propose a window and terms. */
function DraftRequestForm({
  issueId,
  contractors,
  onSaved,
}: {
  issueId: string;
  contractors: readonly EligibleContractor[];
  onSaved: () => void;
}) {
  const { dispatch, clock } = useServices();
  const queryClient = useQueryClient();
  const mutation = useMutation(createInterventionMutation(dispatch, queryClient, issueId));
  const id = useId();
  const [values, setValues] = useState<DraftValues>({ contractorId: "", scope: "", start: "", end: "", terms: "" });
  const [errors, setErrors] = useState<DraftErrors>({});
  const idempotencyKey = useRef<string | null>(null);

  const fieldId = (field: DraftField) => `${id}-${field}`;
  const focusFirst = (next: DraftErrors) => {
    const first = DRAFT_FIELDS.find((field) => next[field]);
    if (first) document.getElementById(fieldId(first))?.focus();
  };

  function change(patch: Partial<DraftValues>) {
    if (mutation.isPending) return;
    idempotencyKey.current = null;
    // A conflict stays until the administrator reloads: editing does not make it go away.
    if (!isApiError(mutation.error, 409)) mutation.reset();
    setValues((current) => ({ ...current, ...patch }));
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const { errors: next, window } = validateDraft(values, clock.now());
    if (Object.keys(next).length > 0 || !window) {
      setErrors(next);
      focusFirst(next);
      return;
    }
    setErrors({});
    idempotencyKey.current ??= randomId();
    mutation.mutate(
      {
        draft: {
          issueId,
          contractorId: values.contractorId,
          scopeExtract: values.scope.trim(),
          window,
          terms: values.terms.trim(),
        },
        idempotencyKey: idempotencyKey.current,
      },
      {
        onSuccess: () => {
          idempotencyKey.current = null;
          onSaved();
        },
        onError: (error) => {
          const fields = serverFieldErrors(error, DRAFT_SERVER_FIELDS, draftMessage);
          if (!fields) return;
          setErrors(fields);
          focusFirst(fields);
          // Eligibility changed since the list was read: read it again, and let the administrator choose again.
          if (isNotEligible(error)) {
            setValues((current) => ({ ...current, contractorId: "" }));
            void queryClient.invalidateQueries({ queryKey: interventionKeys.contractors(issueId) });
          }
        },
      },
    );
  }

  async function reload() {
    idempotencyKey.current = null;
    mutation.reset();
    await queryClient.invalidateQueries({ queryKey: interventionKeys.all });
  }

  const failure =
    mutation.isError && !serverFieldErrors(mutation.error, DRAFT_SERVER_FIELDS, draftMessage) ? mutation.error : null;
  const conflict = isApiError(failure, 409) ? failure : null;
  const hasActive = conflict ? typeof conflict.extensions["activeInterventionId"] === "string" : false;
  const describedBy = (field: DraftField, ...extra: string[]) =>
    [...extra, errors[field] ? `${fieldId(field)}-error` : null].filter(Boolean).join(" ") || undefined;
  const fieldError = (field: DraftField) =>
    errors[field] ? (
      <p id={`${fieldId(field)}-error`} className="text-destructive text-sm">
        {errors[field]}
      </p>
    ) : null;

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5" aria-label={t.dispatch.title}>
      {Object.keys(errors).length > 0 ? (
        <p role="alert" className="text-destructive text-sm font-medium">
          {t.dispatch.errors.summary}
        </p>
      ) : null}

      <fieldset disabled={mutation.isPending} className="space-y-5">
        <ContractorChoices
          id={fieldId("contractor")}
          contractors={contractors}
          value={values.contractorId}
          onChange={(contractorId) => change({ contractorId })}
          error={errors.contractor}
        />

        <div className="space-y-2">
          <Label htmlFor={fieldId("scope")}>{t.dispatch.scopeLabel}</Label>
          <Textarea
            id={fieldId("scope")}
            value={values.scope}
            onChange={(event) => change({ scope: event.target.value })}
            aria-invalid={errors.scope ? true : undefined}
            aria-describedby={describedBy("scope", `${fieldId("scope")}-hint`, `${fieldId("scope")}-count`)}
          />
          <p id={`${fieldId("scope")}-hint`} className="text-muted-foreground text-sm">
            {t.dispatch.scopeHint}
          </p>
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
            aria-describedby={describedBy("terms", `${fieldId("terms")}-hint`, `${fieldId("terms")}-count`)}
          />
          <p id={`${fieldId("terms")}-hint`} className="text-muted-foreground text-sm">
            {t.dispatch.termsHint}
          </p>
          <p id={`${fieldId("terms")}-count`} className="text-muted-foreground text-sm">
            {t.dispatch.count(codePointLength(values.terms.trim()), TERMS_MAX)}
          </p>
          {fieldError("terms")}
        </div>
      </fieldset>

      {conflict ? (
        <Alert variant="destructive">
          <TriangleAlert aria-hidden />
          <AlertTitle>{hasActive ? t.dispatch.activeTitle : t.dispatch.notDispatchableTitle}</AlertTitle>
          <AlertDescription>
            <p>
              {hasActive
                ? t.dispatch.activeBody
                : t.dispatch.notDispatchable(issueStateText(String(conflict.extensions["currentState"] ?? "")))}
            </p>
            {conflict.correlationId ? (
              <p className="text-xs opacity-80">{t.common.reference(conflict.correlationId)}</p>
            ) : null}
            <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => void reload()}>
              <RefreshCw aria-hidden />
              {t.dispatch.reload}
            </Button>
          </AlertDescription>
        </Alert>
      ) : failure ? (
        <ErrorState error={failure} />
      ) : null}

      <SubmitButton pending={mutation.isPending} pendingLabel={t.dispatch.saving}>
        {t.dispatch.save}
      </SubmitButton>
    </form>
  );
}

/** No active intervention yet: the criteria, then the contractors to choose from, or why there are none. */
function NewDraft({ issueId, onSaved }: { issueId: string; onSaved: () => void }) {
  return (
    <WithEligibleContractors issueId={issueId}>
      {({ criteria, items }) => (
        <div className="space-y-5">
          <p className="text-muted-foreground text-sm">{t.dispatch.intro}</p>
          <CriteriaSummary criteria={criteria} />
          <Separator />
          {!criteria.dispatchable ? (
            <Alert role="status">
              <Info aria-hidden />
              <AlertTitle>{t.dispatch.notDispatchableTitle}</AlertTitle>
              <AlertDescription>{t.dispatch.notDispatchable(issueStateText(criteria.issueState))}</AlertDescription>
            </Alert>
          ) : items.length === 0 ? (
            <NoEligibleContractor criteria={criteria} />
          ) : (
            <DraftRequestForm issueId={issueId} contractors={items} onSaved={onSaved} />
          )}
        </div>
      )}
    </WithEligibleContractors>
  );
}

/** Choose another eligible contractor for the draft, against the version the administrator opened it on. */
function ReplaceContractor({
  intervention,
  contractors,
  onDone,
  onCancel,
}: {
  intervention: Intervention;
  contractors: readonly EligibleContractor[];
  onDone: () => void;
  onCancel: () => void;
}) {
  const { dispatch } = useServices();
  const queryClient = useQueryClient();
  const mutation = useMutation(
    replaceContractorMutation(dispatch, queryClient, intervention.issueId, intervention.interventionId),
  );
  const id = useId();
  const [contractorId, setContractorId] = useState(intervention.contractor.contractorId);
  const [error, setError] = useState<string | undefined>();
  /** The intervention version the choice is based on; moves only on an explicit reload. */
  const [basis, setBasis] = useState(intervention.version);
  const idempotencyKey = useRef<string | null>(null);
  const unchanged = contractorId === intervention.contractor.contractorId;

  function choose(next: string) {
    if (mutation.isPending) return;
    idempotencyKey.current = null;
    setError(undefined);
    if (!isApiError(mutation.error, 409)) mutation.reset();
    setContractorId(next);
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!contractorId) {
      setError(draftMessage("contractor", "required"));
      document.getElementById(`${id}-contractor`)?.focus();
      return;
    }
    idempotencyKey.current ??= randomId();
    mutation.mutate(
      { version: basis, contractorId, idempotencyKey: idempotencyKey.current },
      {
        onSuccess: () => {
          idempotencyKey.current = null;
          onDone();
        },
        onError: (failure) => {
          const fields = serverFieldErrors(failure, { contractorId: "contractor" } as const, draftMessage);
          if (!fields) return;
          setError(fields.contractor);
          document.getElementById(`${id}-contractor`)?.focus();
          if (isNotEligible(failure)) {
            setContractorId("");
            void queryClient.invalidateQueries({ queryKey: interventionKeys.contractors(intervention.issueId) });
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
    mutation.isError && !serverFieldErrors(mutation.error, { contractorId: "contractor" } as const, draftMessage)
      ? mutation.error
      : null;
  const conflict = isApiError(failure, 409) || isApiError(failure, 422) ? failure : null;
  const currentState = conflict ? String(conflict.extensions["currentState"] ?? "") : "";
  const [title, body] = !conflict
    ? ["", ""]
    : conflict.code === "VERSION_CONFLICT"
      ? [t.dispatch.conflictTitle, t.dispatch.conflictBody]
      : conflict.code === "CONTRACTOR_ALREADY_CONTACTED"
        ? [t.dispatch.contactedTitle, t.dispatch.contactedBody]
        : conflict.code === "INVALID_TRANSITION"
          ? [t.dispatch.notDraftTitle, t.dispatch.notDraft(interventionStateText(currentState))]
          : [t.common.errorTitle, conflict.message];

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4" aria-label={t.dispatch.changeContractor}>
      <fieldset disabled={mutation.isPending} className="space-y-4">
        <ContractorChoices
          id={`${id}-contractor`}
          contractors={contractors}
          value={contractorId}
          onChange={choose}
          error={error}
        />
      </fieldset>

      {conflict ? (
        <Alert variant="destructive">
          <TriangleAlert aria-hidden />
          <AlertTitle>{title}</AlertTitle>
          <AlertDescription>
            <p>{body}</p>
            {conflict.correlationId ? (
              <p className="text-xs opacity-80">{t.common.reference(conflict.correlationId)}</p>
            ) : null}
            <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => void reload()}>
              <RefreshCw aria-hidden />
              {t.dispatch.reload}
            </Button>
          </AlertDescription>
        </Alert>
      ) : failure ? (
        <ErrorState error={failure} />
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton pending={mutation.isPending} pendingLabel={t.dispatch.savingContractor} disabled={unchanged}>
          {t.dispatch.saveContractor}
        </SubmitButton>
        <Button type="button" variant="ghost" onClick={onCancel} disabled={mutation.isPending}>
          {t.dispatch.cancel}
        </Button>
      </div>
      {unchanged ? <p className="text-muted-foreground text-sm">{t.dispatch.sameContractor}</p> : null}
    </form>
  );
}

/** The saved draft, waiting for approval: contractor, work, window and terms; the contractor can still be changed. */
function DraftSummary({ intervention, onChanged }: { intervention: Intervention; onChanged: () => void }) {
  const { clock } = useServices();
  const [changing, setChanging] = useState(false);
  const changeButton = useRef<HTMLButtonElement>(null);
  const proposal = intervention.proposal;

  const wasChanging = useRef(false);
  // Closing the list puts focus back where the administrator was: on the button that opened it.
  useEffect(() => {
    if (wasChanging.current && !changing) changeButton.current?.focus();
    wasChanging.current = changing;
  }, [changing]);
  const close = () => setChanging(false);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold">{t.dispatch.draftTitle}</h3>
        <Badge variant="outline">{interventionStateText(intervention.state)}</Badge>
      </div>
      <p className="text-muted-foreground text-sm">{t.dispatch.draftHint}</p>
      <dl className="grid gap-3 text-sm sm:grid-cols-[auto_1fr] sm:gap-x-6">
        <dt className="text-muted-foreground">{t.dispatch.contractorLabel}</dt>
        <dd className="flex flex-wrap items-center gap-2">
          {intervention.contractor.displayName}
          {intervention.contractor.synthetic ? <Badge variant="outline">{t.dispatch.synthetic}</Badge> : null}
        </dd>
        {proposal ? (
          <>
            <dt className="text-muted-foreground">{t.dispatch.scopeLabel}</dt>
            <dd className="break-words whitespace-pre-wrap">{proposal.scopeExtract}</dd>
            <dt className="text-muted-foreground">{t.dispatch.windowLabel}</dt>
            <dd>{windowText(proposal.window)}</dd>
            <dt className="text-muted-foreground">{t.dispatch.termsLabel}</dt>
            <dd className="break-words whitespace-pre-wrap">{proposal.terms}</dd>
          </>
        ) : null}
        <dt className="text-muted-foreground">{t.dispatch.savedAt}</dt>
        <dd>
          <time dateTime={intervention.createdAt}>{timeAgo(intervention.createdAt, clock.now())}</time>
        </dd>
      </dl>

      {changing ? (
        <>
          <Separator />
          <WithEligibleContractors issueId={intervention.issueId}>
            {({ criteria, items }) => (
              <div className="space-y-4">
                <CriteriaSummary criteria={criteria} />
                {items.length === 0 ? (
                  <NoEligibleContractor criteria={criteria} />
                ) : (
                  <ReplaceContractor
                    intervention={intervention}
                    contractors={items}
                    onDone={() => {
                      onChanged();
                      close();
                    }}
                    onCancel={close}
                  />
                )}
              </div>
            )}
          </WithEligibleContractors>
        </>
      ) : (
        <Button ref={changeButton} type="button" variant="outline" size="sm" onClick={() => setChanging(true)}>
          <UserRoundPen aria-hidden />
          {t.dispatch.changeContractor}
        </Button>
      )}
    </div>
  );
}

/**
 * US-06: the intervention request of a triaged issue, for the building's administrators. With no intervention going
 * yet, the eligible contractors and the draft form; with a draft awaiting approval, the draft and its contractor.
 * Shown only in those two cases: once a request is sent, the approval (US-07) and booking (US-08) panels take over.
 */
export function InterventionRequestPanel({ issue }: { issue: Issue }) {
  const { dispatch } = useServices();
  const interventions = useQuery(issueInterventionsQuery(dispatch, issue.issueId));
  const [notice, setNotice] = useState<string | null>(null);
  const active = activeIntervention(interventions.data);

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
  if (active && active.state !== "awaiting_approval") return null;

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
          <DraftSummary intervention={active} onChanged={() => setNotice(t.dispatch.contractorChanged)} />
        ) : (
          <NewDraft issueId={issue.issueId} onSaved={() => setNotice(t.dispatch.saved)} />
        )}
      </CardContent>
    </Card>
  );
}
