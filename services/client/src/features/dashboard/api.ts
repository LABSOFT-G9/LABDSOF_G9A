import { queryOptions } from "@tanstack/react-query";
import type { Issue } from "@/contracts/issue";
import { issueKeys } from "@/features/issues";
import type { IssueApi } from "@/ports/issue-api";

/** Pages read for the figures. With no aggregate endpoint, the dashboard stops here and says so. */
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
