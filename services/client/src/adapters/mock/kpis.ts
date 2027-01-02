import type { Area, AreaCount, BuildingKpis, Issue, IssueCategory, IssueState } from "@/contracts/issue";
import { IssueCategorySchema, IssueStateSchema, TRIAGE_PENDING_AFTER_MS } from "@/contracts/issue";

const ATTENTION_LIMIT = 5;
const UNDER_WAY: ReadonlySet<IssueState> = new Set([
  "in_coordination",
  "scheduled",
  "in_progress",
  "awaiting_validation",
]);

const isOpen = (issue: Issue) => issue.state !== "resolved" && issue.state !== "cancelled";
const awaitingTriage = (issue: Issue) => issue.state === "received" || issue.state === "in_triage";
const urgent = (issue: Issue) =>
  (issue.criticalCheck?.signals.length ?? 0) > 0 ||
  issue.triage?.urgency === "high" ||
  issue.triage?.urgency === "critical";

const medianSeconds = (values: readonly number[]) => {
  if (values.length === 0) return null;
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const ms = sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
  return Math.floor(ms / 1000);
};

/** An issue with, when resolved, the time of its latest resolution (the service reads it from its closures). */
export type KpiIssue = Issue & { readonly resolvedAt?: string | null };

/**
 * `GET /buildings/{id}/kpis` worked out the way the Issue service does (BuildingKpis.java), so the dashboard reads the
 * same figures with mock adapters. The mock keeps the current decision only, so time to triage uses its time.
 */
export function buildingKpis(
  buildingId: string,
  areas: readonly Area[],
  all: readonly KpiIssue[],
  now: Date,
): BuildingKpis {
  const issues = all.filter((issue) => issue.buildingId === buildingId);
  const open = issues.filter(isOpen);
  const age = (issue: Issue) => Math.max(0, now.getTime() - new Date(issue.createdAt).getTime());

  const byState = Object.fromEntries(IssueStateSchema.options.map((state) => [state, 0])) as Record<IssueState, number>;
  for (const issue of issues) byState[issue.state]++;

  const byCategory = Object.fromEntries([...IssueCategorySchema.options, "untriaged"].map((key) => [key, 0])) as Record<
    IssueCategory | "untriaged",
    number
  >;
  for (const issue of open) byCategory[issue.triage?.category ?? "untriaged"]++;

  // The mock's issues name their area by label only; one outside the building's list still counts.
  const openByArea: AreaCount[] = areas.map((area) => ({ areaId: area.areaId, areaLabel: area.label, open: 0 }));
  for (const issue of open) {
    const row = openByArea.find((area) => area.areaLabel === issue.areaLabel);
    if (row) Object.assign(row, { open: row.open + 1 });
    else openByArea.push({ areaId: `label:${issue.areaLabel}`, areaLabel: issue.areaLabel, open: 1 });
  }

  const attention = open
    .filter((issue) => urgent(issue) || awaitingTriage(issue))
    .toSorted(
      (a, b) =>
        Number(urgent(b)) - Number(urgent(a)) ||
        a.createdAt.localeCompare(b.createdAt) ||
        a.issueId.localeCompare(b.issueId),
    )
    .slice(0, ATTENTION_LIMIT)
    .map((issue) => ({
      issueId: issue.issueId,
      areaLabel: issue.areaLabel,
      state: issue.state,
      createdAt: issue.createdAt,
      urgent: urgent(issue),
    }));

  return {
    buildingId,
    asOf: now.toISOString(),
    total: issues.length,
    open: open.length,
    awaitingTriage: open.filter(awaitingTriage).length,
    triageOverdue: open.filter((i) => awaitingTriage(i) && !i.triage && age(i) > TRIAGE_PENDING_AFTER_MS).length,
    urgent: open.filter(urgent).length,
    underWay: open.filter((issue) => UNDER_WAY.has(issue.state)).length,
    resolved: byState.resolved,
    cancelled: byState.cancelled,
    medianOpenAgeSeconds: medianSeconds(open.map(age)),
    medianTimeToTriageSeconds: medianSeconds(
      issues.flatMap((issue) =>
        issue.triage
          ? [Math.max(0, new Date(issue.triage.decidedAt).getTime() - new Date(issue.createdAt).getTime())]
          : [],
      ),
    ),
    medianTimeToCloseSeconds: medianSeconds(
      issues.flatMap((issue) =>
        issue.state === "resolved" && issue.resolvedAt
          ? [Math.max(0, new Date(issue.resolvedAt).getTime() - new Date(issue.createdAt).getTime())]
          : [],
      ),
    ),
    byState,
    byCategory,
    openByArea,
    attention,
  };
}
