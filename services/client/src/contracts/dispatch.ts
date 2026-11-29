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

/** One version of the terms (`InterventionResponse.Proposal`); only what the draft view (US-06) reads. */
export const ProposalSchema = z.object({
  proposalVersion: z.number().int(),
  scopeExtract: z.string(),
  window: WindowSchema,
  terms: z.string(),
  createdAt: z.string(),
});
export type Proposal = z.infer<typeof ProposalSchema>;

/** One intervention, as `GET /interventions?issueId=` lists it for the building's administrators. */
export const InterventionSchema = z.object({
  interventionId: z.string(),
  issueId: z.string(),
  state: InterventionStateSchema,
  version: z.number().int(),
  contractor: z.object({ contractorId: z.string(), displayName: z.string(), synthetic: z.boolean() }),
  /** The current version of the terms. Dispatch always sends it; optional so a booking-only answer still parses. */
  proposal: ProposalSchema.nullish(),
  agreedProposalVersion: z.number().int().nullable(),
  /** The current booking; `null` before the terms are agreed. */
  booking: BookingSchema.nullable(),
  /** Every booking, oldest first: another request after a rejection or failure is a new booking. */
  bookings: z.array(BookingSchema),
  /** Why it is being cancelled or was cancelled; `null` unless a cancellation started. */
  cancellation: z.object({ reasonCode: z.string(), note: z.string().nullable() }).nullable(),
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
  /** The fields of the order, first one first: `displayName`, then `contractorId`. */
  order: z.array(z.string()),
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
