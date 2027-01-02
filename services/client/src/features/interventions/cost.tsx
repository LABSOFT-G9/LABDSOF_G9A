import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Coins, RefreshCw, TriangleAlert } from "lucide-react";
import { type FormEvent, useId, useRef, useState } from "react";
import { useServices } from "@/app/context";
import {
  COST_REASON_MAX,
  COST_SOURCE_MAX,
  costAmountViolation,
  type CostInput,
  type CostRecord,
  textViolation,
} from "@/contracts/dispatch";
import { recordCostMutation, type WorkScope } from "@/features/interventions/api";
import { ConflictAlert, type WorkTarget } from "@/features/interventions/completion";
import { serverFieldErrors, toAmount } from "@/features/interventions/form-helpers";
import { ErrorState } from "@/shared/components/error-state";
import { SubmitButton } from "@/shared/components/submit-button";
import { t } from "@/shared/i18n";
import { isApiError } from "@/shared/lib/errors";
import { formatDateTime } from "@/shared/lib/format";
import { randomId } from "@/shared/lib/id";
import { Alert, AlertDescription } from "@/shared/ui/alert";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import { Textarea } from "@/shared/ui/textarea";

const text = t.interventionCost;
const CURRENCY = "EUR";

const FIELDS = ["amount", "source", "reason"] as const;
type Field = (typeof FIELDS)[number];
type Errors = Partial<Record<Field, string>>;
const SERVER_FIELDS: Record<string, Field> = { amount: "amount", source: "source", reason: "reason" };
const message = (field: Field, reason: string) => text.errors[field][reason] ?? t.work.errors.unknown;

/** Every saved value, newest first: what it was, who gave it, when, from where and why. */
function CostHistory({ costs }: { costs: readonly CostRecord[] }) {
  return (
    <section className="space-y-2">
      <h4 className="text-sm font-medium">{text.history}</h4>
      <ol className="space-y-3">
        {[...costs].reverse().map((cost) => (
          <li key={cost.number} className="space-y-2 rounded-md border p-3 text-sm">
            <p className="font-medium">
              {t.agreement.cost(cost.amount, cost.currency)}
              <span className="text-muted-foreground font-normal">{` · ${text.actions[cost.action]}`}</span>
            </p>
            <dl className="grid gap-2 sm:grid-cols-[auto_1fr] sm:gap-x-6">
              <dt className="text-muted-foreground">{text.recordedAt}</dt>
              <dd>
                <time dateTime={cost.recordedAt}>{formatDateTime(cost.recordedAt)}</time>
              </dd>
              <dt className="text-muted-foreground">{text.source}</dt>
              <dd className="break-words">{cost.source}</dd>
              {cost.reason ? (
                <>
                  <dt className="text-muted-foreground">{text.reason}</dt>
                  <dd className="break-words whitespace-pre-wrap">{cost.reason}</dd>
                </>
              ) : null}
            </dl>
          </li>
        ))}
      </ol>
    </section>
  );
}

/**
 * Sent with the version the form was opened on (`If-Match`), like the other work forms: a change made meanwhile is
 * never overwritten, and the form offers to reload while keeping what was typed.
 */
function CostForm({
  target,
  scope,
  byAdministrator,
  current,
  title,
  onClose,
}: {
  target: WorkTarget;
  scope: WorkScope;
  byAdministrator: boolean;
  current: CostRecord | undefined;
  title: string;
  onClose: () => void;
}) {
  const { dispatch } = useServices();
  const queryClient = useQueryClient();
  const mutation = useMutation(
    recordCostMutation(dispatch, queryClient, target.interventionId, scope, () => {
      onClose();
      target.onDone(byAdministrator ? text.saved.confirmed : text.saved.proposed);
    }),
  );
  const id = useId();
  const [draft, setDraft] = useState({ amount: current?.amount ?? "", source: current?.source ?? "", reason: "" });
  const [errors, setErrors] = useState<Errors>({});
  const [basis, setBasis] = useState(target.version);
  const idempotencyKey = useRef<string | null>(null);
  const fieldId = (field: Field) => `${id}-${field}`;

  function change(patch: Partial<typeof draft>) {
    if (mutation.isPending) return;
    idempotencyKey.current = null;
    if (!isApiError(mutation.error, 409)) mutation.reset();
    setDraft({ ...draft, ...patch });
  }

  function show(next: Errors) {
    setErrors(next);
    const first = FIELDS.find((field) => next[field]);
    if (first) document.getElementById(fieldId(first))?.focus();
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const amount = toAmount(draft.amount);
    const violations: Record<Field, string | null> = {
      amount: costAmountViolation(amount),
      source: textViolation(draft.source, 1, COST_SOURCE_MAX),
      reason: byAdministrator ? textViolation(draft.reason, 1, COST_REASON_MAX) : null,
    };
    const next: Errors = {};
    for (const field of FIELDS) {
      const violation = violations[field];
      if (violation) next[field] = message(field, violation);
    }
    show(next);
    if (Object.keys(next).length > 0) return;
    const cost: CostInput = {
      amount,
      currency: CURRENCY,
      source: draft.source.trim(),
      ...(byAdministrator ? { reason: draft.reason.trim() } : {}),
    };
    idempotencyKey.current ??= randomId();
    target.onSend();
    mutation.mutate(
      { version: basis, cost, idempotencyKey: idempotencyKey.current },
      {
        onSuccess: () => {
          idempotencyKey.current = null;
        },
        onError: (error) => {
          const fields = serverFieldErrors(error, SERVER_FIELDS, message);
          if (fields) show(fields);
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
    mutation.isError && !serverFieldErrors(mutation.error, SERVER_FIELDS, message) ? mutation.error : null;
  const conflict = isApiError(failure, 409) ? failure : null;
  const confirmedMeanwhile = isApiError(failure, 422) && failure.code === "COST_ALREADY_CONFIRMED";
  const described = (field: Field) => ({
    "aria-invalid": errors[field] ? true : undefined,
    "aria-describedby": [`${fieldId(field)}-hint`, errors[field] ? `${fieldId(field)}-error` : null]
      .filter(Boolean)
      .join(" "),
  });
  const notes = (field: Field, hint: string) => (
    <>
      <p id={`${fieldId(field)}-hint`} className="text-muted-foreground text-sm">
        {hint}
      </p>
      {errors[field] ? (
        <p id={`${fieldId(field)}-error`} className="text-destructive text-sm">
          {errors[field]}
        </p>
      ) : null}
    </>
  );

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5" aria-labelledby={`${id}-title`}>
      <div className="space-y-1">
        <h4 id={`${id}-title`} className="text-sm font-semibold">
          {title}
        </h4>
        <p className="text-muted-foreground text-sm">{byAdministrator ? text.administratorIntro : text.proposeIntro}</p>
      </div>
      {Object.keys(errors).length > 0 ? (
        <p role="alert" className="text-destructive text-sm font-medium">
          {t.work.errors.form}
        </p>
      ) : null}

      <fieldset disabled={mutation.isPending} className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor={fieldId("amount")}>{text.amountLabel}</Label>
          <Input
            id={fieldId("amount")}
            inputMode="decimal"
            autoComplete="off"
            value={draft.amount}
            onChange={(event) => change({ amount: event.target.value })}
            className="max-w-40"
            {...described("amount")}
          />
          {notes("amount", text.amountHint)}
        </div>
        <div className="space-y-2">
          <Label htmlFor={fieldId("source")}>{text.sourceLabel}</Label>
          <Input
            id={fieldId("source")}
            autoComplete="off"
            value={draft.source}
            onChange={(event) => change({ source: event.target.value })}
            {...described("source")}
          />
          {notes("source", text.sourceHint)}
        </div>
        {byAdministrator ? (
          <div className="space-y-2">
            <Label htmlFor={fieldId("reason")}>{text.reasonLabel}</Label>
            <Textarea
              id={fieldId("reason")}
              value={draft.reason}
              onChange={(event) => change({ reason: event.target.value })}
              {...described("reason")}
            />
            {notes("reason", text.reasonHint)}
          </div>
        ) : null}
      </fieldset>

      {conflict ? (
        <ConflictAlert error={conflict} onReload={() => void reload()} />
      ) : confirmedMeanwhile ? (
        <Alert variant="destructive">
          <TriangleAlert aria-hidden />
          <AlertDescription>
            <p>{text.errors.alreadyConfirmed}</p>
            <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => void reload()}>
              <RefreshCw aria-hidden />
              {t.work.reload}
            </Button>
          </AlertDescription>
        </Alert>
      ) : failure ? (
        <ErrorState error={failure} />
      ) : null}

      <div className="flex flex-wrap gap-2">
        <SubmitButton pending={mutation.isPending} pendingLabel={text.submitting}>
          <Coins aria-hidden />
          {text.submit}
        </SubmitButton>
        <Button type="button" variant="ghost" onClick={onClose} disabled={mutation.isPending}>
          {text.cancel}
        </Button>
      </div>
    </form>
  );
}

/**
 * US-11: the optional cost of the work. "Not provided" is not a cost of 0.00, and a contractor's proposal always reads
 * as not confirmed. The contractor proposes; an administrator confirms or corrects with a reason the contractor does
 * not see. Once confirmed, the contractor can no longer change it.
 */
export function CostSection({
  costs,
  target,
  scope,
  byAdministrator,
  canRecord,
}: {
  costs: readonly CostRecord[];
  target: WorkTarget;
  scope: WorkScope;
  byAdministrator: boolean;
  canRecord: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const current = costs.at(-1);
  const confirmed = !!current && current.action !== "proposed";
  const locked = !byAdministrator && confirmed;
  const title = byAdministrator
    ? !current
      ? text.open.add
      : confirmed
        ? text.open.correct
        : text.open.confirm
    : current
      ? text.open.proposeAgain
      : text.open.propose;

  return (
    <section className="space-y-4">
      <div className="space-y-1 text-sm">
        <h3 className="font-medium">{text.title}</h3>
        {current ? (
          <p className="flex flex-wrap items-center gap-2">
            <span className="text-muted-foreground">{text.current}: </span>
            <span className="font-medium">{t.agreement.cost(current.amount, current.currency)}</span>
            <Badge variant="outline">{text.statuses[current.action]}</Badge>
          </p>
        ) : (
          <>
            <p>{text.unknown}</p>
            <p className="text-muted-foreground">{text.unknownHint}</p>
          </>
        )}
        {locked ? <p className="text-muted-foreground">{text.confirmedForContractor}</p> : null}
      </div>
      {costs.length > 0 ? <CostHistory costs={costs} /> : null}
      {!canRecord ? null : editing ? (
        <CostForm
          target={target}
          scope={scope}
          byAdministrator={byAdministrator}
          current={current}
          title={title}
          onClose={() => setEditing(false)}
        />
      ) : locked ? null : (
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            target.onSend();
            setEditing(true);
          }}
        >
          <Coins aria-hidden />
          {title}
        </Button>
      )}
    </section>
  );
}
