import { SCOPE_MAX, SCOPE_MIN, TERMS_MAX, TERMS_MIN, textViolation, type Window } from "@/contracts/dispatch";
import { FieldViolationsSchema, type IssueCategory } from "@/contracts/issue";
import { fromLocalInput } from "@/features/interventions/window-input";
import { t } from "@/shared/i18n";
import { isApiError } from "@/shared/lib/errors";
import { formatDateTime } from "@/shared/lib/format";

/** Shared by the intervention screens (US-06, US-07): labels for codes, and the checks of the terms of a request. */

export const categoryText = (category: string) => t.issues.categories[category as IssueCategory] ?? category;
export const issueStateText = (state: string) => t.issues.states[state as keyof typeof t.issues.states] ?? state;
export const interventionStateText = (state: string) =>
  t.booking.interventionStates[state as keyof typeof t.booking.interventionStates] ?? state;

export const windowText = ({ start, end }: { start: string; end: string }) =>
  `${formatDateTime(start)} – ${formatDateTime(end)}`;

/** Field errors as Dispatch reports them (`400`, `errors: [{field, reason}]`), in the form's names. */
export function serverFieldErrors<F extends string>(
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

/** Whether Dispatch refused the request for naming a version that is not the current one (`proposalVersion`). */
export const isNotCurrent = (error: unknown) =>
  isApiError(error, 400) &&
  FieldViolationsSchema.safeParse(error.extensions["errors"]).data?.some(
    (v) => v.field === "proposalVersion" && v.reason === "not_current",
  ) === true;

/** The fields of a request's terms: the work, the window and the terms. */
export type TermsField = "scope" | "start" | "end" | "terms";

/** Dispatch's field names (`window.start`, …) as the forms'. */
export const TERMS_SERVER_FIELDS: Readonly<Record<string, TermsField>> = {
  scopeExtract: "scope",
  "window.start": "start",
  "window.end": "end",
  terms: "terms",
};

export const termsMessage = (field: TermsField, reason: string) =>
  t.dispatch.errors[field][reason] ?? t.dispatch.errors.unknown;

export interface TermsValues {
  readonly scope: string;
  /** `datetime-local` values, in the browser's time zone. */
  readonly start: string;
  readonly end: string;
  readonly terms: string;
}

/**
 * The same checks as Dispatch's `ProposalFields` (scope 10–2,000, terms 1–1,000, a future window whose end follows
 * its start), so most mistakes are explained before sending. `window` is in UTC, or `null` while invalid.
 */
export function validateTerms(values: TermsValues, now: Date) {
  const errors: Partial<Record<TermsField, string>> = {};
  const scope = textViolation(values.scope, SCOPE_MIN, SCOPE_MAX);
  if (scope) errors.scope = termsMessage("scope", scope);
  const window = validateWindow(values, now, errors);
  const terms = textViolation(values.terms, TERMS_MIN, TERMS_MAX);
  if (terms) errors.terms = termsMessage("terms", terms);
  return { errors, window };
}

/** The window alone: required, valid, the start in the future and the end after it. Adds to `errors`. */
export function validateWindow(
  values: { readonly start: string; readonly end: string },
  now: Date,
  errors: Partial<Record<"start" | "end", string>>,
): Window | null {
  const start = fromLocalInput(values.start);
  const end = fromLocalInput(values.end);
  if (!values.start) errors.start = termsMessage("start", "required");
  else if (!start) errors.start = termsMessage("start", "invalid_format");
  else if (Date.parse(start) <= now.getTime()) errors.start = termsMessage("start", "not_in_future");
  if (!values.end) errors.end = termsMessage("end", "required");
  else if (!end) errors.end = termsMessage("end", "invalid_format");
  else if (start && Date.parse(end) <= Date.parse(start)) errors.end = termsMessage("end", "not_after_start");
  return start && end && !errors.start && !errors.end ? { start, end } : null;
}

/** The intervention states in which the work is done and reported (US-09): before them, there is nothing to do yet. */
const WORK_STATES: readonly string[] = ["booked", "in_progress", "completion_reported", "closed"];
export const isWorkState = (state: string) => WORK_STATES.includes(state);

/**
 * What people type as Dispatch wants it: `85`, `85.5` and `85,50` become two decimals with a point. Anything else is
 * left as it is, so `1,000` is refused instead of being read as one euro.
 */
export function toAmount(raw: string): string {
  const typed = raw.trim();
  const parts = /^(-?[0-9]+)(?:[.,]([0-9]{1,2}))?$/.exec(typed);
  return parts ? `${parts[1]}.${(parts[2] ?? "").padEnd(2, "0")}` : typed;
}
