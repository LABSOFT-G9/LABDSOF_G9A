import { mutationOptions, type QueryClient, queryOptions } from "@tanstack/react-query";
import {
  type ChangeTerms,
  type CompletionReportInput,
  type ContractorResponse,
  type CostInput,
  type DraftIntervention,
  type Intervention,
  type InterventionList,
  type ManualConfirmation,
  TERMINAL_INTERVENTION_STATES,
} from "@/contracts/dispatch";
import { issueKeys } from "@/features/issues";
import type { DispatchApi } from "@/ports/dispatch-api";
import { isApiError } from "@/shared/lib/errors";

/** Key factory: every intervention query key starts with "interventions", so one invalidation reaches them all. */
export const interventionKeys = {
  all: ["interventions"] as const,
  forIssue: (issueId: string) => [...interventionKeys.all, "issue", issueId] as const,
  contractors: (issueId: string) => [...interventionKeys.all, "contractors", issueId] as const,
};

/** The issue's intervention that is still going, if any: Dispatch allows one at a time (technical design §3.2). */
export const activeIntervention = (list: InterventionList | undefined): Intervention | undefined =>
  list?.items.find((item) => !TERMINAL_INTERVENTION_STATES.includes(item.state));

/**
 * The contractors who may take the issue now, with the criteria used (US-06). Not retried on a 4xx: a `404` means
 * Dispatch does not know the issue yet, and the panel says so.
 */
export const eligibleContractorsQuery = (dispatch: DispatchApi, issueId: string) =>
  queryOptions({
    queryKey: interventionKeys.contractors(issueId),
    queryFn: ({ signal }) => dispatch.listEligibleContractors(issueId, signal),
  });

export interface DraftVariables {
  readonly draft: DraftIntervention;
  readonly idempotencyKey: string;
}

/** Saving a draft adds an intervention to the issue; the issue is refetched too, for Issue's view of it (US-07-03). */
export const createInterventionMutation = (dispatch: DispatchApi, queryClient: QueryClient, issueId: string) =>
  mutationOptions({
    mutationFn: ({ draft, idempotencyKey }: DraftVariables) => dispatch.createIntervention(draft, idempotencyKey),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: interventionKeys.forIssue(issueId) }),
        queryClient.invalidateQueries({ queryKey: issueKeys.all }),
      ]);
    },
  });

export interface ReplaceContractorVariables {
  readonly version: number;
  readonly contractorId: string;
  readonly idempotencyKey: string;
}

export const replaceContractorMutation = (
  dispatch: DispatchApi,
  queryClient: QueryClient,
  issueId: string,
  interventionId: string,
) =>
  mutationOptions({
    mutationFn: ({ version, contractorId, idempotencyKey }: ReplaceContractorVariables) =>
      dispatch.replaceContractor(interventionId, version, contractorId, idempotencyKey),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: interventionKeys.forIssue(issueId) });
    },
  });

/** How often a booking the worker is still handling is asked again. */
export const BOOKING_POLL_MS = 10_000;

/**
 * Still moving without anyone acting: the worker is calling or checking the calendar, or a cancellation waits for it.
 * The administrator watches these change, so they are asked again.
 */
export const isBookingInFlight = (intervention: Intervention | undefined) =>
  !!intervention &&
  (intervention.state === "cancellation_pending" ||
    (!!intervention.booking &&
      (intervention.booking.state === "requested" ||
        intervention.booking.state === "uncertain" ||
        intervention.booking.pendingAction !== null)));

/**
 * The issue's interventions, newest first. Dispatch answers `404` for an issue it does not know yet (its projection
 * of Issue's events lags behind): that is shown as no intervention, not as an error.
 */
export const issueInterventionsQuery = (dispatch: DispatchApi, issueId: string) =>
  queryOptions({
    queryKey: interventionKeys.forIssue(issueId),
    queryFn: async ({ signal }): Promise<InterventionList> => {
      try {
        return await dispatch.listInterventions(issueId, signal);
      } catch (error) {
        if (isApiError(error, 404)) return { items: [] };
        throw error;
      }
    },
    refetchInterval: (query) => (isBookingInFlight(query.state.data?.items[0]) ? BOOKING_POLL_MS : false),
  });

export interface ManualConfirmationVariables {
  readonly version: number;
  readonly confirmation: ManualConfirmation;
  readonly idempotencyKey: string;
}

/**
 * The confirmation books the intervention; Issue moves the issue to `scheduled` when it applies `BookingConfirmed`
 * (US-07-03), so the issue is refetched too. On a conflict nothing is, so the form keeps what the administrator typed.
 */
export const manualConfirmationMutation = (
  dispatch: DispatchApi,
  queryClient: QueryClient,
  issueId: string,
  interventionId: string,
) =>
  mutationOptions({
    mutationFn: ({ version, confirmation, idempotencyKey }: ManualConfirmationVariables) =>
      dispatch.confirmManually(interventionId, version, confirmation, idempotencyKey),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: interventionKeys.forIssue(issueId) }),
        queryClient.invalidateQueries({ queryKey: issueKeys.all }),
      ]);
    },
  });

export interface ApproveVariables {
  readonly version: number;
  readonly proposalVersion: number;
  readonly idempotencyKey: string;
}

/**
 * Approving sends the request (US-07), or agrees the terms of a counterproposal; Issue then moves the issue (US-07-03),
 * so the issue is refetched too.
 */
export const approveProposalMutation = (
  dispatch: DispatchApi,
  queryClient: QueryClient,
  issueId: string,
  interventionId: string,
) =>
  mutationOptions({
    mutationFn: ({ version, proposalVersion, idempotencyKey }: ApproveVariables) =>
      dispatch.approveProposal(interventionId, version, proposalVersion, idempotencyKey),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: interventionKeys.forIssue(issueId) }),
        queryClient.invalidateQueries({ queryKey: issueKeys.all }),
      ]);
    },
  });

export interface ChangeTermsVariables {
  readonly version: number;
  readonly terms: ChangeTerms;
  readonly idempotencyKey: string;
}

export const changeTermsMutation = (
  dispatch: DispatchApi,
  queryClient: QueryClient,
  issueId: string,
  interventionId: string,
) =>
  mutationOptions({
    mutationFn: ({ version, terms, idempotencyKey }: ChangeTermsVariables) =>
      dispatch.changeTerms(interventionId, version, terms, idempotencyKey),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: interventionKeys.forIssue(issueId) });
    },
  });

/** Key factory of the contractor's requests: every key starts with "assignments", so one invalidation reaches them. */
export const assignmentKeys = {
  all: ["assignments"] as const,
  list: () => [...assignmentKeys.all, "list"] as const,
  detail: (interventionId: string) => [...assignmentKeys.all, "detail", interventionId] as const,
};

/** The requests sent to the signed-in contractor, last changed first (US-07). */
export const assignmentsQuery = (dispatch: DispatchApi) =>
  queryOptions({ queryKey: assignmentKeys.list(), queryFn: ({ signal }) => dispatch.listAssignments(signal) });

/** One request as its contractor sees it. `404` (not theirs, or not sent) becomes the not-found page. */
export const assignmentQuery = (dispatch: DispatchApi, interventionId: string) =>
  queryOptions({
    queryKey: assignmentKeys.detail(interventionId),
    queryFn: ({ signal }) => dispatch.getAssignment(interventionId, signal),
  });

export interface RespondVariables {
  readonly version: number;
  readonly response: ContractorResponse;
  readonly idempotencyKey: string;
}

export const respondMutation = (dispatch: DispatchApi, queryClient: QueryClient, interventionId: string) =>
  mutationOptions({
    mutationFn: ({ version, response, idempotencyKey }: RespondVariables) =>
      dispatch.respond(interventionId, version, response, idempotencyKey),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: assignmentKeys.all });
    },
  });

/** Where a work command is made from: an issue's page (its administrator) or the contractor's request page. */
export type WorkScope = { readonly issueId: string } | { readonly contractor: true };

/**
 * After a work command, what shows the intervention is fetched again: the issue's interventions and the issue (Issue
 * moves it to `awaiting_validation` or back when it applies the event), or the contractor's requests.
 *
 * The commands below call `onDone` after this, from the mutation itself. A callback given to `mutate()` would not run
 * once its form is gone, and a form goes away as soon as the new state arrives, which can be before the issue does.
 */
async function invalidateWork(queryClient: QueryClient, scope: WorkScope) {
  if ("issueId" in scope) {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: interventionKeys.forIssue(scope.issueId) }),
      queryClient.invalidateQueries({ queryKey: issueKeys.all }),
    ]);
  } else {
    await queryClient.invalidateQueries({ queryKey: assignmentKeys.all });
  }
}

export interface StartWorkVariables {
  readonly version: number;
  readonly idempotencyKey: string;
}

/** The contractor starts the work (US-09), optional: `booked` → `in_progress`. */
export const startWorkMutation = (
  dispatch: DispatchApi,
  queryClient: QueryClient,
  interventionId: string,
  onDone: () => void,
) =>
  mutationOptions({
    mutationFn: ({ version, idempotencyKey }: StartWorkVariables) =>
      dispatch.startWork(interventionId, version, idempotencyKey),
    onSuccess: async () => {
      await invalidateWork(queryClient, { contractor: true });
      onDone();
    },
  });

export interface CompletionVariables {
  readonly version: number;
  readonly report: CompletionReportInput;
  readonly idempotencyKey: string;
}

/** The work is reported done (US-09), by the contractor or by an administrator for them. Not a closure. */
export const reportCompletionMutation = (
  dispatch: DispatchApi,
  queryClient: QueryClient,
  interventionId: string,
  scope: WorkScope,
  onDone: () => void,
) =>
  mutationOptions({
    mutationFn: ({ version, report, idempotencyKey }: CompletionVariables) =>
      dispatch.reportCompletion(interventionId, version, report, idempotencyKey),
    onSuccess: async () => {
      await invalidateWork(queryClient, scope);
      onDone();
    },
  });

export interface ReworkVariables {
  readonly version: number;
  readonly reason: string;
  readonly idempotencyKey: string;
}

/** The administrator sends the latest report back (US-09): the intervention is `in_progress` again. */
export const requestReworkMutation = (
  dispatch: DispatchApi,
  queryClient: QueryClient,
  issueId: string,
  interventionId: string,
  onDone: () => void,
) =>
  mutationOptions({
    mutationFn: ({ version, reason, idempotencyKey }: ReworkVariables) =>
      dispatch.requestRework(interventionId, version, reason, idempotencyKey),
    onSuccess: async () => {
      await invalidateWork(queryClient, { issueId });
      onDone();
    },
  });

export interface RecordCostVariables {
  readonly version: number;
  readonly cost: CostInput;
  readonly idempotencyKey: string;
}

/** The cost is proposed by the contractor, or confirmed or corrected by an administrator (US-11). No state changes. */
export const recordCostMutation = (
  dispatch: DispatchApi,
  queryClient: QueryClient,
  interventionId: string,
  scope: WorkScope,
  onDone: () => void,
) =>
  mutationOptions({
    mutationFn: ({ version, cost, idempotencyKey }: RecordCostVariables) =>
      dispatch.recordCost(interventionId, version, cost, idempotencyKey),
    onSuccess: async () => {
      await invalidateWork(queryClient, scope);
      onDone();
    },
  });
