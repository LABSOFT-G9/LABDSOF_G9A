import type { DispatchApi } from "@/ports/dispatch-api";
import type { IssueApi } from "@/ports/issue-api";
import type { NotificationApi } from "@/ports/notification-api";

const unused = (name: string) => () => Promise.reject(new Error(`${name} was not expected in this test`));

/** An IssueApi whose every method fails loudly unless the test replaces it. */
export function stubIssueApi(overrides: Partial<IssueApi> = {}): IssueApi {
  return {
    list: unused("list"),
    listAreas: unused("listAreas"),
    getBuildingKpis: unused("getBuildingKpis"),
    submitReport: unused("submitReport"),
    getReport: unused("getReport"),
    listReports: unused("listReports"),
    getIssue: unused("getIssue"),
    getHistory: unused("getHistory"),
    triage: unused("triage"),
    publish: unused("publish"),
    closeIssue: unused("closeIssue"),
    cancelIssue: unused("cancelIssue"),
    reopenIssue: unused("reopenIssue"),
    // Every administrator's issue page asks for it; most tests are about something else.
    getDuplicates: async (issueId) => ({
      issueId,
      version: 1,
      source: "rules",
      rulesVersion: "duplicate-candidates-v1",
      windowDays: 14,
      reports: [],
      candidates: [],
      associations: [],
    }),
    associate: unused("associate"),
    setImpact: unused("setImpact"),
    setSubscription: unused("setSubscription"),
    ...overrides,
  };
}

/** A DispatchApi whose every method fails loudly unless the test replaces it. */
export function stubDispatchApi(overrides: Partial<DispatchApi> = {}): DispatchApi {
  return {
    listEligibleContractors: unused("listEligibleContractors"),
    createIntervention: unused("createIntervention"),
    replaceContractor: unused("replaceContractor"),
    approveProposal: unused("approveProposal"),
    changeTerms: unused("changeTerms"),
    listAssignments: unused("listAssignments"),
    getAssignment: unused("getAssignment"),
    respond: unused("respond"),
    listInterventions: unused("listInterventions"),
    confirmManually: unused("confirmManually"),
    startWork: unused("startWork"),
    reportCompletion: unused("reportCompletion"),
    requestRework: unused("requestRework"),
    recordCost: unused("recordCost"),
    ...overrides,
  };
}

/** A NotificationApi whose every method fails loudly unless the test replaces it. */
export function stubNotificationApi(overrides: Partial<NotificationApi> = {}): NotificationApi {
  return {
    list: unused("list"),
    unreadCount: unused("unreadCount"),
    markRead: unused("markRead"),
    markAllRead: unused("markAllRead"),
    ...overrides,
  };
}
