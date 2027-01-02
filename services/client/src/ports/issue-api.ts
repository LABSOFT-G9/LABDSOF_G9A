import type {
  Area,
  AssociationRequest,
  AssociationResult,
  BuildingKpis,
  ClosureRequest,
  ClosureResult,
  DuplicateReview,
  History,
  Impact,
  Issue,
  IssuePage,
  PublicationRequest,
  PublicationResult,
  ReopeningRequest,
  Report,
  ReportPage,
  ReportReceipt,
  SubmitReport,
  Subscription,
  TriageRequest,
  TriageResult,
} from "@/contracts/issue";

/** One page of a list: `GET /reports` and `GET /issues` take the same parameters. */
export interface PageParams {
  /** Only this building's items. Omit for all the caller may see. */
  readonly buildingId?: string;
  /** Zero-based. */
  readonly page?: number;
}
export type ReportListParams = PageParams;
export type IssueListParams = PageParams;

/** The Issue service, as the client needs it. Grows one method per use case (ADR-009). */
export interface IssueApi {
  /**
   * Issues the caller may see, newest first, one page at a time: those of the buildings the caller administers, those
   * of the caller's own reports and (US-04-01, #147) those shared with the caller's buildings. The server
   * filters. `signal` comes from TanStack Query, which aborts the request
   * when nobody needs the answer any more (the user left the page).
   */
  list(params: IssueListParams, signal?: AbortSignal): Promise<IssuePage>;

  /** Areas of a building the caller belongs to, for the report form (US-01). */
  listAreas(buildingId: string, signal?: AbortSignal): Promise<Area[]>;

  /** The building's figures (US-25), for its administrators only; `404` for anyone else, residents included. */
  getBuildingKpis(buildingId: string, signal?: AbortSignal): Promise<BuildingKpis>;

  /**
   * Report a fault (US-01). `idempotencyKey` identifies one user action: send the same key when retrying it, so the
   * service replays the original receipt instead of creating a second report.
   */
  submitReport(report: SubmitReport, idempotencyKey: string): Promise<ReportReceipt>;

  /** One report, for its author or an administrator of the building; `404` for anyone else. */
  getReport(reportId: string, signal?: AbortSignal): Promise<Report>;

  /** Own reports plus every report of the buildings the caller administers, newest first. */
  listReports(params: ReportListParams, signal?: AbortSignal): Promise<ReportPage>;

  /** One issue, projected for the caller's role (US-02); `404` outside the caller's scope. */
  getIssue(issueId: string, signal?: AbortSignal): Promise<Issue>;

  /** The issue's history: every entry for its administrators, `public` entries only for residents (US-02). */
  getHistory(issueId: string, signal?: AbortSignal): Promise<History>;

  /**
   * Record the administrator's triage decision (US-02). `version` is the issue version the decision was made on, sent
   * as `If-Match`: if someone changed the issue since, the service answers `409 VERSION_CONFLICT` and nothing changes.
   */
  triage(issueId: string, version: number, decision: TriageRequest, idempotencyKey: string): Promise<TriageResult>;

  /**
   * Publish or change the issue's shared summary for the building's residents (US-04). Administrators only; `version`
   * is sent as `If-Match`, so a summary never replaces a change it did not see (`409 VERSION_CONFLICT`).
   */
  publish(
    issueId: string,
    version: number,
    publication: PublicationRequest,
    idempotencyKey: string,
  ): Promise<PublicationResult>;

  /**
   * Resolve the issue (US-09): `validated` once the completion report reached it, or `manual` with a justification.
   * Dispatch then ends an intervention that is still active. `version` is sent as `If-Match`, like a triage decision.
   */
  closeIssue(issueId: string, version: number, closure: ClosureRequest, idempotencyKey: string): Promise<ClosureResult>;

  /** Cancel an open issue, with a reason (US-09). Final: a cancelled issue cannot be reopened. */
  cancelIssue(issueId: string, version: number, reason: string, idempotencyKey: string): Promise<ClosureResult>;

  /**
   * Send a resolved issue back to triage (US-09). Refused with `409 INTERVENTION_ENDING` while an earlier
   * intervention has not ended yet.
   */
  reopenIssue(
    issueId: string,
    version: number,
    reopening: ReopeningRequest,
    idempotencyKey: string,
  ): Promise<ClosureResult>;

  /**
   * Issues that may be the same fault as this one, with the reasons and both reports' text, and the pairs already
   * decided (US-05). Administrators only.
   */
  getDuplicates(issueId: string, signal?: AbortSignal): Promise<DuplicateReview>;

  /**
   * Confirm or reject that two issues are the same fault, or undo that (US-05). Neither issue is merged or closed.
   * `version` is sent as `If-Match`, and the other issue's version is in the body: a change to either answers `409`.
   */
  associate(
    issueId: string,
    version: number,
    association: AssociationRequest,
    idempotencyKey: string,
  ): Promise<AssociationResult>;

  /**
   * Say the issue affects the caller (`true`) or withdraw that (`false`). Only the caller's own contribution changes;
   * repeating either is safe (PUT/DELETE). Answers the new count.
   */
  setImpact(issueId: string, affected: boolean): Promise<Impact>;

  /** Turn the caller's notification subscription on or off. Independent of the impact; repeating is safe. */
  setSubscription(issueId: string, subscribed: boolean): Promise<Subscription>;
}
