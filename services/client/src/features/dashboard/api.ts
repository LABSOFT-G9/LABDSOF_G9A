import { queryOptions } from "@tanstack/react-query";
import type { BuildingKpis, Issue } from "@/contracts/issue";
import { issueKeys } from "@/features/issues";
import type { IssueApi } from "@/ports/issue-api";

/**
 * Pages of issues read for the resident's figures and the lists that need whole issues (an administrator's floor
 * list). The dashboard stops here and says so. An administrator's figures come from `GET /buildings/{id}/kpis`.
 */
export const DASHBOARD_PAGES = 5;

export interface DashboardIssues {
  readonly items: readonly Issue[];
  /** Every issue the caller may see was loaded. */
  readonly complete: boolean;
}

/** Under the "issues" key, so a triage or any other issue change refreshes the dashboard too. */
export const dashboardIssuesQuery = (issues: IssueApi) =>
  queryOptions({
    queryKey: [...issueKeys.all, "dashboard"] as const,
    queryFn: async ({ signal }): Promise<DashboardIssues> => {
      const items: Issue[] = [];
      for (let page = 0; page < DASHBOARD_PAGES; page++) {
        const result = await issues.list({ page }, signal);
        items.push(...result.items);
        if (!result.hasMore) return { items, complete: true };
      }
      return { items, complete: false };
    },
  });

/** A building's figures for its administrators (US-25). Under the "issues" key too, so a triage refreshes them. */
export const buildingKpisQuery = (issues: IssueApi, buildingId: string) =>
  queryOptions({
    queryKey: [...issueKeys.all, "kpis", buildingId] as const,
    queryFn: ({ signal }): Promise<BuildingKpis> => issues.getBuildingKpis(buildingId, signal),
  });
