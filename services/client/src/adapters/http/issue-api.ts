import type { HttpClient } from "@/adapters/http/client";
import {
  AreaListSchema,
  AssociationResultSchema,
  BuildingKpisSchema,
  ClosureResultSchema,
  DuplicateReviewSchema,
  HistorySchema,
  IssuePageSchema,
  ImpactSchema,
  IssueSchema,
  PublicationResultSchema,
  ReportPageSchema,
  ReportReceiptSchema,
  ReportSchema,
  SubscriptionSchema,
  TriageResultSchema,
} from "@/contracts/issue";
import type { IssueApi } from "@/ports/issue-api";

const PREFIX = "/api/issue";
const segment = encodeURIComponent;

function pageQuery(page: number, buildingId: string | undefined): string {
  const query = new URLSearchParams({ page: String(page) });
  if (buildingId) query.set("buildingId", buildingId);
  return query.toString();
}

/** The Issue service behind the edge prefix /api/issue (technical design §4.1). */
export function httpIssueApi(http: HttpClient): IssueApi {
  return {
    list: ({ buildingId, page = 0 }, signal) =>
      http.get(`${PREFIX}/issues?${pageQuery(page, buildingId)}`, IssuePageSchema, signal),
    listAreas: (buildingId, signal) =>
      http.get(`${PREFIX}/buildings/${segment(buildingId)}/areas`, AreaListSchema, signal),
    getBuildingKpis: (buildingId, signal) =>
      http.get(`${PREFIX}/buildings/${segment(buildingId)}/kpis`, BuildingKpisSchema, signal),
    submitReport: (report, idempotencyKey) =>
      http.request("POST", `${PREFIX}/reports`, { schema: ReportReceiptSchema, body: report, idempotencyKey }),
    getReport: (reportId, signal) => http.get(`${PREFIX}/reports/${segment(reportId)}`, ReportSchema, signal),
    listReports: ({ buildingId, page = 0 }, signal) =>
      http.get(`${PREFIX}/reports?${pageQuery(page, buildingId)}`, ReportPageSchema, signal),
    getIssue: (issueId, signal) => http.get(`${PREFIX}/issues/${segment(issueId)}`, IssueSchema, signal),
    getHistory: (issueId, signal) => http.get(`${PREFIX}/issues/${segment(issueId)}/history`, HistorySchema, signal),
    triage: (issueId, version, decision, idempotencyKey) =>
      http.request("POST", `${PREFIX}/issues/${segment(issueId)}/triage`, {
        schema: TriageResultSchema,
        body: decision,
        ifMatch: version,
        idempotencyKey,
      }),
    publish: (issueId, version, publication, idempotencyKey) =>
      http.request("POST", `${PREFIX}/issues/${segment(issueId)}/publication`, {
        schema: PublicationResultSchema,
        body: publication,
        ifMatch: version,
        idempotencyKey,
      }),
    closeIssue: (issueId, version, closure, idempotencyKey) =>
      http.request("POST", `${PREFIX}/issues/${segment(issueId)}/closure`, {
        schema: ClosureResultSchema,
        body: closure,
        ifMatch: version,
        idempotencyKey,
      }),
    cancelIssue: (issueId, version, reason, idempotencyKey) =>
      http.request("POST", `${PREFIX}/issues/${segment(issueId)}/cancellation`, {
        schema: ClosureResultSchema,
        body: { reason },
        ifMatch: version,
        idempotencyKey,
      }),
    reopenIssue: (issueId, version, reopening, idempotencyKey) =>
      http.request("POST", `${PREFIX}/issues/${segment(issueId)}/reopening`, {
        schema: ClosureResultSchema,
        body: reopening,
        ifMatch: version,
        idempotencyKey,
      }),
    getDuplicates: (issueId, signal) =>
      http.get(`${PREFIX}/issues/${segment(issueId)}/duplicate-candidates`, DuplicateReviewSchema, signal),
    associate: (issueId, version, association, idempotencyKey) =>
      http.request("POST", `${PREFIX}/issues/${segment(issueId)}/associations`, {
        schema: AssociationResultSchema,
        body: association,
        ifMatch: version,
        idempotencyKey,
      }),
    setImpact: (issueId, affected) =>
      http.request(affected ? "PUT" : "DELETE", `${PREFIX}/issues/${segment(issueId)}/impact`, {
        schema: ImpactSchema,
      }),
    setSubscription: (issueId, subscribed) =>
      http.request(subscribed ? "PUT" : "DELETE", `${PREFIX}/issues/${segment(issueId)}/subscription`, {
        schema: SubscriptionSchema,
      }),
  };
}
