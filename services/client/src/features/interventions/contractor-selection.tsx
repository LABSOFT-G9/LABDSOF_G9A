import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleHelp, Info, RefreshCw, TriangleAlert, UserRoundPen } from "lucide-react";
import { type FormEvent, Fragment, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { useServices } from "@/app/context";
import {
  type ContractorRanking,
  type EligibilityCriteria,
  type EligibleContractor,
  type EligibleContractors,
  type Intervention,
  SCOPE_MAX,
  TERMS_MAX,
} from "@/contracts/dispatch";
import { codePointLength, FieldViolationsSchema } from "@/contracts/issue";
import {
  createInterventionMutation,
  eligibleContractorsQuery,
  interventionKeys,
  replaceContractorMutation,
} from "@/features/interventions/api";
import {
  categoryText,
  interventionStateText,
  issueStateText,
  serverFieldErrors,
  validateTerms,
} from "@/features/interventions/form-helpers";
import { ErrorState } from "@/shared/components/error-state";
import { SubmitButton } from "@/shared/components/submit-button";
import { t } from "@/shared/i18n";
import { isApiError } from "@/shared/lib/errors";
import { formatDateTime } from "@/shared/lib/format";
import { randomId } from "@/shared/lib/id";
import { Alert, AlertDescription, AlertTitle } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import { Separator } from "@/shared/ui/separator";
import { Skeleton } from "@/shared/ui/skeleton";
import { Textarea } from "@/shared/ui/textarea";

/*
 * US-06-02: the administrator's view of the contractors Dispatch finds eligible for a triaged issue, with the criteria
 * used and what the catalogue does not know, and the draft request form. US-12 adds the score behind the order. Saving a draft sends nothing (US-07 sends it
 * once approved). Until the request is first sent, its contractor can be replaced, against the version on screen.
 */

function matchedText(code: string): string {
  if (code.startsWith("specialisation:")) return t.dispatch.matchedSpecialisation(categoryText(code.slice(15)));
  return t.dispatch.matched[code] ?? code;
}

const isNotEligible = (error: unknown) =>
  isApiError(error, 400) &&
  FieldViolationsSchema.safeParse(error.extensions["errors"]).data?.some(
    (v) => v.field === "contractorId" && v.reason === "not_eligible",
  ) === true;

/** What every listed contractor meets, the order and the score: so the list and an empty list explain themselves. */
function CriteriaSummary({
  criteria,
  contractors,
}: {
  criteria: EligibilityCriteria;
  contractors: readonly EligibleContractor[];
}) {
  const { ranking } = criteria;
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
        {contractors.length > 0 ? (
          <>
            <dt className="text-muted-foreground">{t.dispatch.rankingLabel}</dt>
            <dd className="space-y-1">
              <p>
                {ranking.applied
                  ? t.dispatch.ranking({
                      ...ranking.weights,
                      eur: ranking.priceScaleEur,
                      km: ranking.distanceScaleKm,
                    })
                  : (t.dispatch.rankingFallback[ranking.fallbackReason ?? ""] ?? t.dispatch.rankingFallbackOther)}
              </p>
              <p>{t.dispatch.rankingAdvice}</p>
              {contractors.some((c) => c.synthetic) ? <p>{t.dispatch.rankingSynthetic}</p> : null}
            </dd>
          </>
        ) : null}
      </dl>
    </section>
  );
}

/** What the score compares, each with its date, then the points: only what the catalogue knows. */
function ComparedFacts({ contractor }: { contractor: EligibleContractor }) {
  const { price, distance, availability, score } = contractor;
  const facts = [
    price && {
      label: t.dispatch.priceLabel,
      value: t.dispatch.perVisit(price.amount, price.currency),
      at: price.updatedAt,
    },
    distance && { label: t.dispatch.distanceLabel, value: t.dispatch.km(distance.km), at: distance.updatedAt },
    availability && {
      label: t.dispatch.availabilityLabel,
      value: t.dispatch.availability[availability.level] ?? availability.level,
      at: availability.updatedAt,
    },
  ].filter((fact) => fact !== null);
  return (
    <>
      {facts.map(({ label, value, at }) => (
        <Fragment key={label}>
          <dt>{label}</dt>
          <dd>
            {value} ({t.dispatch.updated(formatDateTime(at))})
          </dd>
        </Fragment>
      ))}
      {score ? (
        <>
          <dt>{t.dispatch.scoreLabel}</dt>
          <dd>
            {t.dispatch.points(score.total)}: {t.dispatch.scoreParts(score)}
          </dd>
        </>
      ) : null}
    </>
  );
}

/** The contractors as one radio group: name, marks, why each is listed, what is compared and what is not known. */
function ContractorChoices({
  id,
  ranking,
  contractors,
  value,
  onChange,
  error,
}: {
  id: string;
  ranking: ContractorRanking;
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
                    {contractor.score ? (
                      <Badge variant="secondary">{t.dispatch.points(contractor.score.total)}</Badge>
                    ) : ranking.applied ? (
                      <Badge variant="outline">{t.dispatch.notRanked}</Badge>
                    ) : null}
                  </Label>
                  <dl
                    id={detailsId}
                    className="text-muted-foreground grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]"
                  >
                    <dt>{t.dispatch.specialisationsLabel}</dt>
                    <dd>{contractor.specialisations.map(categoryText).join(", ")}</dd>
                    <dt>{t.dispatch.meetsLabel}</dt>
                    <dd>{contractor.matched.map(matchedText).join(", ")}</dd>
                    <ComparedFacts contractor={contractor} />
                    {contractor.stale.length > 0 ? (
                      <>
                        <dt>{t.dispatch.staleLabel}</dt>
                        <dd>
                          {contractor.stale.map((code) => t.dispatch.unknown[code] ?? code).join(", ")}.{" "}
                          {t.dispatch.staleHint(ranking.availabilityMaxDays)}
                        </dd>
                      </>
                    ) : null}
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
  const { errors: termErrors, window } = validateTerms(values, now);
  const errors: DraftErrors = { ...termErrors };
  if (!values.contractorId) errors.contractor = draftMessage("contractor", "required");
  return { errors, window };
}

/** A new draft request: choose a contractor, describe the work, propose a window and terms. */
function DraftRequestForm({
  issueId,
  ranking,
  contractors,
  onSaved,
}: {
  issueId: string;
  ranking: ContractorRanking;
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
          ranking={ranking}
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
export function NewDraft({ issueId, onSaved }: { issueId: string; onSaved: () => void }) {
  return (
    <WithEligibleContractors issueId={issueId}>
      {({ criteria, items }) => (
        <div className="space-y-5">
          <p className="text-muted-foreground text-sm">{t.dispatch.intro}</p>
          <CriteriaSummary criteria={criteria} contractors={items} />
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
            <DraftRequestForm issueId={issueId} ranking={criteria.ranking} contractors={items} onSaved={onSaved} />
          )}
        </div>
      )}
    </WithEligibleContractors>
  );
}

/** Choose another eligible contractor for the draft, against the version the administrator opened it on. */
function ReplaceContractor({
  intervention,
  ranking,
  contractors,
  onDone,
  onCancel,
}: {
  intervention: Intervention;
  ranking: ContractorRanking;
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
          ranking={ranking}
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

/**
 * "Change contractor" while the draft was never sent: the eligible contractors, and the choice saved against the
 * version on screen. Closing it puts focus back on the button that opened it.
 */
export function ChangeContractor({ intervention, onChanged }: { intervention: Intervention; onChanged: () => void }) {
  const [changing, setChanging] = useState(false);
  const changeButton = useRef<HTMLButtonElement>(null);
  const wasChanging = useRef(false);
  useEffect(() => {
    if (wasChanging.current && !changing) changeButton.current?.focus();
    wasChanging.current = changing;
  }, [changing]);
  const close = () => setChanging(false);

  if (!changing) {
    return (
      <Button ref={changeButton} type="button" variant="outline" size="sm" onClick={() => setChanging(true)}>
        <UserRoundPen aria-hidden />
        {t.dispatch.changeContractor}
      </Button>
    );
  }
  return (
    <div className="w-full space-y-4">
      <Separator />
      <WithEligibleContractors issueId={intervention.issueId}>
        {({ criteria, items }) => (
          <div className="space-y-4">
            <CriteriaSummary criteria={criteria} contractors={items} />
            {items.length === 0 ? (
              <NoEligibleContractor criteria={criteria} />
            ) : (
              <ReplaceContractor
                intervention={intervention}
                ranking={criteria.ranking}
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
    </div>
  );
}
