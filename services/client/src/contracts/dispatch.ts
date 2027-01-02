import { z } from "zod";
import { codePointLength, hasForbiddenCharacter } from "@/contracts/issue";

/*
 * Dispatch service contracts, hand-written until the service publishes its OpenAPI document (ADR-002). Paths are
 * relative to the edge prefix /api/dispatch (services/dispatch README, "API"). The shapes match Dispatch's
 * `InterventionResponse`, `BookingResponse` and `BookingCommandResponse` as merged in #161 (US-08-01). Dispatch writes
 * absent values as `null`. Only what the screens read is parsed; zod drops the rest, so US-07-02 (#102) can add the
 * approval and response fields here without changing these.
 */

/** Intervention states from technical design §3.2 (`InterventionState` in services/dispatch). */
export const InterventionStateSchema = z.enum([
  "awaiting_approval",
  "sent",
  "scheduling_pending",
  "booked",
  "in_progress",
  "completion_reported",
  "cancellation_pending",
  "declined",
  "cancelled",
  "closed",
]);
export type InterventionState = z.infer<typeof InterventionStateSchema>;

/**
 * Booking states (`BookingState`, technical design 4.5). A booking is its own aggregate: its state is kept apart from
 * the intervention's.
 */
export const BookingStateSchema = z.enum([
  "requested",
  "uncertain",
  "confirmed",
  "rejected",
  "failed",
  "discrepancy",
  "cancelled",
]);
export type BookingState = z.infer<typeof BookingStateSchema>;

/** Who confirmed the booking: the calendar, or the administrator by hand. */
export const BookingSourceSchema = z.enum(["calendar", "manual"]);
export type BookingSource = z.infer<typeof BookingSourceSchema>;

/** How a manual confirmation was agreed (`ManualSource`). */
export const ManualSourceSchema = z.enum(["phone", "email", "in_person"]);
export type ManualSource = z.infer<typeof ManualSourceSchema>;

/** What the booking worker does next (`BookingAction`). */
export const BookingActionSchema = z.enum(["create", "reconcile", "verify", "orphan_check", "cancel"]);
export type BookingAction = z.infer<typeof BookingActionSchema>;

export const WindowSchema = z.object({ start: z.string(), end: z.string() });
export type Window = z.infer<typeof WindowSchema>;

/** A booking as the building's administrators see it (`BookingResponse`). */
export const BookingSchema = z.object({
  bookingId: z.string(),
  state: BookingStateSchema,
  /** `null` until confirmed. */
  source: BookingSourceSchema.nullable(),
  /** The window asked of the calendar: the agreed one. */
  requestedWindow: WindowSchema,
  /** The window booked; the administrator's for a manual confirmation. */
  bookedWindow: WindowSchema,
  externalRef: z.string().nullable(),
  /**
   * Why it failed, was rejected or is a discrepancy (services/dispatch README, "Booking"). A plain string, so a code
   * added later is still shown, as a generic reason.
   */
  reasonCode: z.string().nullable(),
  pendingAction: BookingActionSchema.nullable(),
  lastReconciledAt: z.string().nullable(),
  manual: z.object({ source: ManualSourceSchema, reason: z.string().nullable(), confirmedAt: z.string() }).nullable(),
  calls: z.array(z.object({ action: z.string(), outcome: z.string(), at: z.string() })),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Booking = z.infer<typeof BookingSchema>;

/** Who wrote a proposal version: the administrator, or the contractor with a counterproposal (US-07). */
export const ProposalAuthorSchema = z.enum(["administrator", "contractor"]);
export type ProposalAuthor = z.infer<typeof ProposalAuthorSchema>;

/** The contractor's answer to an approved version (`ResponseDecision`). */
export const ResponseDecisionSchema = z.enum(["accept", "decline", "counterpropose"]);
export type ResponseDecision = z.infer<typeof ResponseDecisionSchema>;

/** Why a contractor declines (`DeclineReason`). */
export const DeclineReasonSchema = z.enum(["unavailable", "outside_expertise", "terms_not_acceptable", "other"]);
export type DeclineReason = z.infer<typeof DeclineReasonSchema>;

/** A cost estimate: the amount is a decimal string (`"85.00"`), so nothing is rounded; the currency is `EUR`. */
export const CostSchema = z.object({ amount: z.string(), currency: z.string() });
export type Cost = z.infer<typeof CostSchema>;

/** The contractor's answer recorded on the version it answered (`InterventionResponse.Response`). */
export const ProposalResponseSchema = z.object({
  decision: z.string(),
  /** With a decline. A plain string, so a reason added later is still shown, by its code. */
  reasonCode: z.string().nullable(),
  /** The contractor's text with a decline, if any. */
  note: z.string().nullable(),
  /** The version a counterproposal created. */
  counterProposalVersion: z.number().int().nullable(),
  respondedAt: z.string(),
});
export type ProposalResponse = z.infer<typeof ProposalResponseSchema>;

/**
 * One version of the terms (`InterventionResponse.Proposal`). The US-07 fields are optional so an answer without them
 * (a fixture of the booking screens, say) still parses; Dispatch always sends them.
 */
export const ProposalSchema = z.object({
  proposalVersion: z.number().int(),
  authorRole: ProposalAuthorSchema.optional(),
  scopeExtract: z.string(),
  window: WindowSchema,
  terms: z.string(),
  /** `null` when the version has none. */
  proposedCost: CostSchema.nullish(),
  createdAt: z.string(),
  /** `null` until the administrator approved this version. */
  approvedAt: z.string().nullish(),
  /** `null` until the contractor answered this version. */
  response: ProposalResponseSchema.nullish(),
});
export type Proposal = z.infer<typeof ProposalSchema>;

/**
 * A completion report (`CompletionResponse`, US-09). Kept after a rework request, so every report and why it was sent
 * back stays visible. The contractor's view has no `reason`: that is the administrator's, for reporting on their behalf.
 */
export const CompletionSchema = z.object({
  /** 1 for the intervention's first report. */
  number: z.number().int(),
  summary: z.string(),
  performedAt: z.string(),
  /** `contractor`, or `administrator` when reported on the contractor's behalf. */
  reporterRole: z.string(),
  reason: z.string().nullable(),
  reportedAt: z.string(),
  /** Why the administrator sent it back; `null` unless they did. */
  reworkReason: z.string().nullable(),
  reworkRequestedAt: z.string().nullable(),
});
export type Completion = z.infer<typeof CompletionSchema>;

/** One intervention, as `GET /interventions?issueId=` lists it for the building's administrators. */
export const InterventionSchema = z.object({
  interventionId: z.string(),
  issueId: z.string(),
  state: InterventionStateSchema,
  version: z.number().int(),
  contractor: z.object({ contractorId: z.string(), displayName: z.string(), synthetic: z.boolean() }),
  /** The current version of the terms. Dispatch always sends it; optional so a booking-only answer still parses. */
  proposal: ProposalSchema.nullish(),
  /** Every version, oldest first, with its approval and the contractor's answer (US-07). */
  proposals: z.array(ProposalSchema).optional(),
  /** The version the administrator approved and sent; `null` before, and again after new terms. */
  approvedProposalVersion: z.number().int().nullish(),
  agreedProposalVersion: z.number().int().nullable(),
  /** The current booking; `null` before the terms are agreed. */
  booking: BookingSchema.nullable(),
  /** Every booking, oldest first: another request after a rejection or failure is a new booking. */
  bookings: z.array(BookingSchema),
  /** Why it is being cancelled or was cancelled; `null` unless a cancellation started. */
  cancellation: z.object({ reasonCode: z.string(), note: z.string().nullable() }).nullable(),
  /** Every completion report, oldest first (US-09). Dispatch always sends it; empty when absent. */
  completions: z.array(CompletionSchema).default([]),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Intervention = z.infer<typeof InterventionSchema>;

/** `GET /interventions?issueId=`: newest first, terminal ones included. */
export const InterventionListSchema = z.object({ items: z.array(InterventionSchema) });
export type InterventionList = z.infer<typeof InterventionListSchema>;

/** Intervention states after which the issue may get another intervention (technical design §3.2). */
export const TERMINAL_INTERVENTION_STATES: readonly InterventionState[] = ["declined", "cancelled", "closed"];

/*
 * Contractor selection (US-06), as merged in #152: `GET /contractors?issueId=`, `POST /interventions` and
 * `PATCH /interventions/{id}` (services/dispatch README, "Contractor selection").
 */

/** How the score is made (US-12), and whether it decided the order (`EligibleContractorsResponse.Ranking`). */
export const ContractorRankingSchema = z.object({
  /** `false`: too few contractors could be compared, so the order is US-06's and nobody has a score. */
  applied: z.boolean(),
  /** `fewer_than_two_comparable`, or `null` when applied. */
  fallbackReason: z.string().nullable(),
  /** The most points each criterion can earn; they add up to 100. */
  weights: z.object({ price: z.number(), distance: z.number(), availability: z.number() }),
  /** The price per visit and the distance from which that criterion earns nothing. */
  priceScaleEur: z.string(),
  distanceScaleKm: z.string(),
  /** An older availability indication is stale. */
  availabilityMaxDays: z.number(),
});
export type ContractorRanking = z.infer<typeof ContractorRankingSchema>;

/**
 * What Dispatch used to choose the contractors (`EligibleContractorsResponse.Criteria`). Codes are plain strings, so
 * a rule or order field added later is still shown, by its code.
 */
export const EligibilityCriteriaSchema = z.object({
  /** The issue's decided category; `null` while undecided, and then nobody is eligible. */
  category: z.string().nullable(),
  /** The issue's state as Dispatch last saw it. */
  issueState: z.string(),
  /** Whether a draft may be saved for the issue now. */
  dispatchable: z.boolean(),
  /** What every listed contractor meets: `active`, `specialisation`, `coverage:building`. */
  eligibility: z.array(z.string()),
  /** The fields of the order, first one first: `score` when ranked, `displayName`, then `contractorId`. */
  order: z.array(z.string()),
  ranking: ContractorRankingSchema,
});
export type EligibilityCriteria = z.infer<typeof EligibilityCriteriaSchema>;

/** One eligible contractor (`EligibleContractorsResponse.Item`). */
export const EligibleContractorSchema = z.object({
  contractorId: z.string(),
  displayName: z.string(),
  synthetic: z.boolean(),
  specialisations: z.array(z.string()),
  /** Why this contractor is listed: `specialisation:<category>`, `coverage:building`. */
  matched: z.array(z.string()),
  /** What the catalogue does not know (`price`, `distance`, `availability`): shown as unknown, never invented. */
  unknown: z.array(z.string()),
  /** What it knows, but too old to compare (`availability`). */
  stale: z.array(z.string()),
  /** Per visit; `null` when unknown, as are the next two. */
  price: z.object({ amount: z.string(), currency: z.string(), updatedAt: z.string() }).nullable(),
  distance: z.object({ km: z.string(), updatedAt: z.string() }).nullable(),
  /** `available`, `limited` or `unavailable`: an indication, never an acceptance or a booking. */
  availability: z.object({ level: z.string(), updatedAt: z.string() }).nullable(),
  /** Points per criterion, adding up to `total`; `null` when not ranked, and then still selectable. */
  score: z.object({ total: z.string(), price: z.string(), distance: z.string(), availability: z.string() }).nullable(),
});
export type EligibleContractor = z.infer<typeof EligibleContractorSchema>;

/** `GET /contractors?issueId=`: the eligible contractors in the documented order, and the criteria used. */
export const EligibleContractorsSchema = z.object({
  issueId: z.string(),
  criteria: EligibilityCriteriaSchema,
  items: z.array(EligibleContractorSchema),
});
export type EligibleContractors = z.infer<typeof EligibleContractorsSchema>;

/** `ProposalFields` in services/dispatch: the work description and the terms, counted in code points once trimmed. */
export const SCOPE_MIN = 10;
export const SCOPE_MAX = 2_000;
export const TERMS_MIN = 1;
export const TERMS_MAX = 1_000;

/**
 * `PlainText.violation` in services/dispatch: trimmed, counted in code points, no control characters other than tab
 * and line breaks, no lone surrogates. `null` when the text is valid.
 */
export function textViolation(raw: string | undefined, min: number, max: number): string | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return "required";
  const length = codePointLength(trimmed);
  if (length < min) return "too_short";
  if (length > max) return "too_long";
  if (hasForbiddenCharacter(trimmed)) return "invalid_characters";
  return null;
}

/** `POST /interventions`: the draft request. Saving it sends nothing to the contractor. */
export const DraftInterventionSchema = z.object({
  issueId: z.string(),
  contractorId: z.string(),
  scopeExtract: z.string(),
  window: WindowSchema,
  terms: z.string(),
});
export type DraftIntervention = z.infer<typeof DraftInterventionSchema>;

/** `201` of `POST /interventions` (`DraftReceiptResponse`). */
export const DraftReceiptSchema = z.object({
  interventionId: z.string(),
  state: InterventionStateSchema,
  version: z.number().int(),
  proposalVersion: z.number().int(),
  contractorId: z.string(),
});
export type DraftReceipt = z.infer<typeof DraftReceiptSchema>;

/** `200` of `PATCH /interventions/{id}` (`ContractorReplacedResponse`). */
export const ContractorReplacedSchema = z.object({
  interventionId: z.string(),
  state: InterventionStateSchema,
  version: z.number().int(),
  contractorId: z.string(),
});
export type ContractorReplaced = z.infer<typeof ContractorReplacedSchema>;

/*
 * Agreeing the terms (US-07), as merged in #158: `POST /interventions/{id}/approval`, `/proposals` and `/response`,
 * and the contractor's reads `GET /interventions?assigned=me` and `GET /interventions/{id}` (services/dispatch README).
 */

/** `200` of `POST /interventions/{id}/approval`: `sent`, or `scheduling_pending` for a contractor's counterproposal. */
export const ProposalApprovedSchema = z.object({
  interventionId: z.string(),
  state: InterventionStateSchema,
  version: z.number().int(),
  approvedProposalVersion: z.number().int(),
});
export type ProposalApproved = z.infer<typeof ProposalApprovedSchema>;

/** `POST /interventions/{id}/proposals`: new terms before the contractor's answer. The contractor stays. */
export const ChangeTermsSchema = z.object({ scopeExtract: z.string(), window: WindowSchema, terms: z.string() });
export type ChangeTerms = z.infer<typeof ChangeTermsSchema>;

/** `200` of `POST /interventions/{id}/proposals`: `awaiting_approval` with the new version. */
export const TermsChangedSchema = z.object({
  interventionId: z.string(),
  state: InterventionStateSchema,
  version: z.number().int(),
  proposalVersion: z.number().int(),
});
export type TermsChanged = z.infer<typeof TermsChangedSchema>;

/** `InterventionAgreement.NOTE_MAX` in services/dispatch: the note of a decline. */
export const DECLINE_NOTE_MAX = 500;

/**
 * `POST /interventions/{id}/response`: the contractor's answer to the version named. A decline carries a reason and
 * an optional note; a counterproposal a window, terms and an optional cost. Dispatch ignores the fields that do not
 * belong to the decision, and the client does not send them.
 */
export type ContractorResponse =
  | { readonly proposalVersion: number; readonly decision: "accept" }
  | {
      readonly proposalVersion: number;
      readonly decision: "decline";
      readonly reasonCode: DeclineReason;
      readonly note?: string;
    }
  | {
      readonly proposalVersion: number;
      readonly decision: "counterpropose";
      readonly window: Window;
      readonly terms: string;
      readonly proposedCost?: Cost;
    };

/** `200` of `POST /interventions/{id}/response`; `proposalVersion` is the new one after a counterproposal. */
export const ResponseRecordedSchema = z.object({
  interventionId: z.string(),
  state: InterventionStateSchema,
  version: z.number().int(),
  proposalVersion: z.number().int(),
});
export type ResponseRecorded = z.infer<typeof ResponseRecordedSchema>;

/**
 * A request as the assigned contractor sees it (`AssignmentResponse`): the work, the versions sent to them and their
 * own counterproposals. Never the issue, the report or a resident.
 */
export const AssignmentSchema = z.object({
  interventionId: z.string(),
  state: InterventionStateSchema,
  version: z.number().int(),
  contractor: z.object({ contractorId: z.string(), displayName: z.string(), synthetic: z.boolean() }),
  /** `category` and `urgency` are `null` while undecided. */
  work: z.object({ category: z.string().nullable(), urgency: z.string().nullable(), areaLabel: z.string() }),
  /** The version the contractor can answer now; `null` unless the request is `sent`. */
  awaitingResponseTo: z.number().int().nullable(),
  agreedProposalVersion: z.number().int().nullable(),
  proposals: z.array(ProposalSchema),
  /** The current booking, `null` before the terms are agreed. */
  booking: z
    .object({ state: BookingStateSchema, source: BookingSourceSchema.nullable(), window: WindowSchema })
    .nullable(),
  /** Their completion reports, oldest first, without the administrator's reasons (US-09). Empty when absent. */
  completions: z.array(CompletionSchema).default([]),
  updatedAt: z.string(),
});
export type Assignment = z.infer<typeof AssignmentSchema>;

/** `GET /interventions?assigned=me`: the requests sent to the caller, last changed first. */
export const AssignmentListSchema = z.object({ items: z.array(AssignmentSchema) });
export type AssignmentList = z.infer<typeof AssignmentListSchema>;

/** `BookingCommands.REASON_MAX` in services/dispatch. */
export const MANUAL_REASON_MAX = 500;

/** `POST /interventions/{id}/manual-confirmation`: the agreed window, how it was agreed and why. */
export const ManualConfirmationSchema = z.object({
  window: WindowSchema,
  source: ManualSourceSchema,
  reason: z.string(),
});
export type ManualConfirmation = z.infer<typeof ManualConfirmationSchema>;

/** Answer of the booking commands (`BookingCommandResponse`). `bookingState` is `null` for a replay. */
export const BookingCommandResultSchema = z.object({
  interventionId: z.string(),
  state: InterventionStateSchema,
  version: z.number().int(),
  bookingState: BookingStateSchema.nullable(),
});
export type BookingCommandResult = z.infer<typeof BookingCommandResultSchema>;

/*
 * Doing the work (US-09), as merged in #162: `POST /interventions/{id}/start`, `/completion` and `/rework`
 * (services/dispatch README, "API" and "Work and completion"). Each needs `If-Match` and an `Idempotency-Key`.
 */

/** `InterventionExecution.SUMMARY_MIN` / `SUMMARY_MAX` / `REASON_MAX` in services/dispatch. */
export const COMPLETION_SUMMARY_MIN = 10;
export const COMPLETION_SUMMARY_MAX = 2_000;
export const EXECUTION_REASON_MAX = 500;

/**
 * `POST /interventions/{id}/completion`: what was done and when (RFC 3339, not in the future). `reason` only when an
 * administrator reports it on the contractor's behalf, and then it is required.
 */
export interface CompletionReportInput {
  readonly summary: string;
  readonly performedAt: string;
  readonly reason?: string;
}

/** `200` of start, completion and rework (`ExecutionResponse`): the intervention's new state and version. */
export const ExecutionResultSchema = z.object({
  interventionId: z.string(),
  state: InterventionStateSchema,
  version: z.number().int(),
});
export type ExecutionResult = z.infer<typeof ExecutionResultSchema>;
