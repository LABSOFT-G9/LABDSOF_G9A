import type {
  Assignment,
  AssignmentList,
  BookingCommandResult,
  ChangeTerms,
  ContractorReplaced,
  ContractorResponse,
  DraftIntervention,
  DraftReceipt,
  EligibleContractors,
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
}
