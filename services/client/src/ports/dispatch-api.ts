import type {
  Assignment,
  AssignmentList,
  BookingCommandResult,
  ChangeTerms,
  CompletionReportInput,
  ContractorReplaced,
  ContractorResponse,
  CostInput,
  CostRecorded,
  DraftIntervention,
  DraftReceipt,
  EligibleContractors,
  ExecutionResult,
  InterventionList,
  ManualConfirmation,
  ProposalApproved,
  ResponseRecorded,
  TermsChanged,
} from "@/contracts/dispatch";

/** The Dispatch service, as the client needs it. Grows one method per use case (ADR-009). */
export interface DispatchApi {
  /**
   * The contractors who may take the issue now, in the documented order (name, then ID), with the criteria used and
   * what the catalogue does not know (US-06). Administrators of the issue's building only; `404` for anyone else, and
   * for an issue Dispatch does not know yet.
   */
  listEligibleContractors(issueId: string, signal?: AbortSignal): Promise<EligibleContractors>;

  /**
   * Save a draft request for the issue (US-06): `awaiting_approval`, version 1. It sends nothing to the contractor.
   * `400` lists every invalid field at once, and `contractorId` `not_eligible` when eligibility changed since the list
   * was read; `409 INVALID_TRANSITION` when the issue is not dispatchable or already has an active intervention
   * (`activeInterventionId`). The same `idempotencyKey` and body replays the first answer.
   */
  createIntervention(draft: DraftIntervention, idempotencyKey: string): Promise<DraftReceipt>;

  /**
   * Select another contractor for a draft (US-06). `version` is the intervention version the administrator was
   * looking at, sent as `If-Match`: `409 VERSION_CONFLICT` if it changed. `422 CONTRACTOR_ALREADY_CONTACTED` once the
   * request was sent, `409 INVALID_TRANSITION` once it left `awaiting_approval`.
   */
  replaceContractor(
    interventionId: string,
    version: number,
    contractorId: string,
    idempotencyKey: string,
  ): Promise<ContractorReplaced>;

  /**
   * Approve the current proposal version and send the request (US-07): `sent`, or `scheduling_pending` when the
   * version is the contractor's counterproposal (that is their acceptance too). `version` is sent as `If-Match`.
   * `400 proposalVersion not_current`; `409 INVALID_TRANSITION` / `VERSION_CONFLICT`; `422 CONTRACTOR_HAS_NO_ACCOUNT`
   * (only a contractor with a login can be sent a request) and `422 CONTRACTOR_NOT_ELIGIBLE`.
   */
  approveProposal(
    interventionId: string,
    version: number,
    proposalVersion: number,
    idempotencyKey: string,
  ): Promise<ProposalApproved>;

  /**
   * New terms before the contractor's answer (US-07), from `awaiting_approval` or `sent`: a new version, back to
   * `awaiting_approval`, and an earlier approval no longer counts. `version` is sent as `If-Match`.
   */
  changeTerms(
    interventionId: string,
    version: number,
    terms: ChangeTerms,
    idempotencyKey: string,
  ): Promise<TermsChanged>;

  /** The requests sent to the signed-in contractor, last changed first (US-07). Empty for anyone else. */
  listAssignments(signal?: AbortSignal): Promise<AssignmentList>;

  /**
   * One request as its contractor sees it (US-07): the work, the versions sent and their own counterproposals. `404`
   * before it is sent to them, and for anyone else.
   */
  getAssignment(interventionId: string, signal?: AbortSignal): Promise<Assignment>;

  /**
   * The contractor's answer to the version they were sent (US-07): accept (`scheduling_pending`), decline
   * (`declined`) or counterpropose (`awaiting_approval`, a new version). `version` is the request's version, sent as
   * `If-Match`. `400 proposalVersion not_current`; `409 INVALID_TRANSITION` once it is no longer `sent`.
   */
  respond(
    interventionId: string,
    version: number,
    response: ContractorResponse,
    idempotencyKey: string,
  ): Promise<ResponseRecorded>;

  /**
   * The issue's interventions, newest first, terminal ones included (US-08). Administrators of the issue's building
   * only; `404` for anyone else, and for an issue Dispatch does not know yet.
   */
  listInterventions(issueId: string, signal?: AbortSignal): Promise<InterventionList>;

  /**
   * Confirm the booking by hand (US-08): the administrator agreed the window with the contractor by phone, email or in
   * person. Only while the intervention is `scheduling_pending`. `version` is the intervention version the form was
   * opened on, sent as `If-Match` (`409 VERSION_CONFLICT` if it changed); `409 INVALID_TRANSITION` once it is booked.
   */
  confirmManually(
    interventionId: string,
    version: number,
    confirmation: ManualConfirmation,
    idempotencyKey: string,
  ): Promise<BookingCommandResult>;

  /**
   * The assigned contractor starts the work (US-09), optional: `booked` → `in_progress`. `404` for anyone else;
   * `409 INVALID_TRANSITION` / `VERSION_CONFLICT`, also with the issue's state once it is resolved or cancelled.
   */
  startWork(interventionId: string, version: number, idempotencyKey: string): Promise<ExecutionResult>;

  /**
   * The work is reported complete (US-09), from `booked` or `in_progress`: `completion_reported`, not a closure. By the
   * assigned contractor, or by an administrator of the building with a reason. `400` per field (`summary`,
   * `performedAt`, `reason`), then `409` as for start.
   */
  reportCompletion(
    interventionId: string,
    version: number,
    report: CompletionReportInput,
    idempotencyKey: string,
  ): Promise<ExecutionResult>;

  /**
   * The building's administrator sends the latest report back (US-09), with a reason: `completion_reported` →
   * `in_progress`. The report stays in the history with the reason. `400 reason`, then `409` as for start.
   */
  requestRework(
    interventionId: string,
    version: number,
    reason: string,
    idempotencyKey: string,
  ): Promise<ExecutionResult>;

  /**
   * Save the intervention's cost (US-11): proposed by the assigned contractor, or confirmed or corrected by an
   * administrator of the building with a reason. From `booked` on, also once closed; never needed for anything else.
   * `version` is sent as `If-Match`. `400` per field (`amount`, `currency`, `source`, `reason`), `409` as for start, and
   * `422 COST_ALREADY_CONFIRMED` for a contractor once an administrator confirmed.
   */
  recordCost(interventionId: string, version: number, cost: CostInput, idempotencyKey: string): Promise<CostRecorded>;
}
