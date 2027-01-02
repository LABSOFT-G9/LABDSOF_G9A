import type { HttpClient } from "@/adapters/http/client";
import {
  AssignmentListSchema,
  AssignmentSchema,
  BookingCommandResultSchema,
  ContractorReplacedSchema,
  CostRecordedSchema,
  DraftReceiptSchema,
  EligibleContractorsSchema,
  ExecutionResultSchema,
  InterventionListSchema,
  ProposalApprovedSchema,
  ResponseRecordedSchema,
  TermsChangedSchema,
} from "@/contracts/dispatch";
import type { DispatchApi } from "@/ports/dispatch-api";

const PREFIX = "/api/dispatch";
const segment = encodeURIComponent;

/** The Dispatch service behind the edge prefix /api/dispatch (technical design §4.1). */
export function httpDispatchApi(http: HttpClient): DispatchApi {
  return {
    listEligibleContractors: (issueId, signal) =>
      http.get(
        `${PREFIX}/contractors?${new URLSearchParams({ issueId }).toString()}`,
        EligibleContractorsSchema,
        signal,
      ),
    createIntervention: (draft, idempotencyKey) =>
      http.request("POST", `${PREFIX}/interventions`, { schema: DraftReceiptSchema, body: draft, idempotencyKey }),
    replaceContractor: (interventionId, version, contractorId, idempotencyKey) =>
      http.request("PATCH", `${PREFIX}/interventions/${segment(interventionId)}`, {
        schema: ContractorReplacedSchema,
        body: { contractorId },
        ifMatch: version,
        idempotencyKey,
      }),
    approveProposal: (interventionId, version, proposalVersion, idempotencyKey) =>
      http.request("POST", `${PREFIX}/interventions/${segment(interventionId)}/approval`, {
        schema: ProposalApprovedSchema,
        body: { proposalVersion },
        ifMatch: version,
        idempotencyKey,
      }),
    changeTerms: (interventionId, version, terms, idempotencyKey) =>
      http.request("POST", `${PREFIX}/interventions/${segment(interventionId)}/proposals`, {
        schema: TermsChangedSchema,
        body: terms,
        ifMatch: version,
        idempotencyKey,
      }),
    listAssignments: (signal) =>
      http.get(
        `${PREFIX}/interventions?${new URLSearchParams({ assigned: "me" }).toString()}`,
        AssignmentListSchema,
        signal,
      ),
    getAssignment: (interventionId, signal) =>
      http.get(`${PREFIX}/interventions/${segment(interventionId)}`, AssignmentSchema, signal),
    respond: (interventionId, version, response, idempotencyKey) =>
      http.request("POST", `${PREFIX}/interventions/${segment(interventionId)}/response`, {
        schema: ResponseRecordedSchema,
        body: response,
        ifMatch: version,
        idempotencyKey,
      }),
    listInterventions: (issueId, signal) =>
      http.get(
        `${PREFIX}/interventions?${new URLSearchParams({ issueId }).toString()}`,
        InterventionListSchema,
        signal,
      ),
    confirmManually: (interventionId, version, confirmation, idempotencyKey) =>
      http.request("POST", `${PREFIX}/interventions/${segment(interventionId)}/manual-confirmation`, {
        schema: BookingCommandResultSchema,
        body: confirmation,
        ifMatch: version,
        idempotencyKey,
      }),
    startWork: (interventionId, version, idempotencyKey) =>
      http.request("POST", `${PREFIX}/interventions/${segment(interventionId)}/start`, {
        schema: ExecutionResultSchema,
        ifMatch: version,
        idempotencyKey,
      }),
    reportCompletion: (interventionId, version, report, idempotencyKey) =>
      http.request("POST", `${PREFIX}/interventions/${segment(interventionId)}/completion`, {
        schema: ExecutionResultSchema,
        body: report,
        ifMatch: version,
        idempotencyKey,
      }),
    requestRework: (interventionId, version, reason, idempotencyKey) =>
      http.request("POST", `${PREFIX}/interventions/${segment(interventionId)}/rework`, {
        schema: ExecutionResultSchema,
        body: { reason },
        ifMatch: version,
        idempotencyKey,
      }),
    recordCost: (interventionId, version, cost, idempotencyKey) =>
      http.request("PUT", `${PREFIX}/interventions/${segment(interventionId)}/cost`, {
        schema: CostRecordedSchema,
        body: cost,
        ifMatch: version,
        idempotencyKey,
      }),
  };
}
