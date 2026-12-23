import type { Issue, IssueCategory, IssueState } from "@/contracts/issue";
import { TRIAGE_PENDING_AFTER_MS } from "@/contracts/issue";
import { type FloorLevel, floorOf } from "@/shared/lib/building";

const CLOSED: ReadonlySet<IssueState> = new Set(["resolved", "cancelled"]);
const AWAITING_TRIAGE: ReadonlySet<IssueState> = new Set(["received", "in_triage"]);
const UNDER_WAY: ReadonlySet<IssueState> = new Set([
  "in_coordination",
  "scheduled",
  "in_progress",
  "awaiting_validation",
]);

export const isOpen = (issue: Issue) => !CLOSED.has(issue.state);
/** A critical-check signal, or a decided urgency of high or critical. */
export const isUrgent = (issue: Issue) =>
  (issue.criticalCheck?.signals.length ?? 0) > 0 ||
  issue.triage?.urgency === "critical" ||
  issue.triage?.urgency === "high";

export interface Kpis {
  readonly total: number;
  readonly open: number;
  readonly awaitingTriage: number;
  /** Untriaged for longer than the technical design's 2 minutes: an administrator should classify by hand. */
  readonly triagePending: number;
  readonly urgent: number;
  readonly underWay: number;
  readonly resolved: number;
  /** Median age of the open issues, in milliseconds; `null` with none open. */
  readonly medianOpenAgeMs: number | null;
  readonly byState: ReadonlyMap<IssueState, number>;
  /** Decided category of each open issue; `null` for the untriaged. */
  readonly byCategory: ReadonlyMap<IssueCategory | null, number>;
  /** Open issues per floor, read from their area (an assumption, see shared/lib/building.ts). */
  readonly byFloor: ReadonlyMap<FloorLevel | null, number>;
  /** Open issues to look at first: urgent ones, then the longest waiting for triage. At most five. */
  readonly attention: readonly Issue[];
}

const bump = <K>(map: Map<K, number>, key: K) => map.set(key, (map.get(key) ?? 0) + 1);

const median = (values: number[]) => {
  if (values.length === 0) return null;
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

/**
 * A resident's figures, worked out in the client from the issues they may see (their own and those shared with the
 * building): they describe the issues loaded, which the page says when it did not load them all. An administrator's
 * figures come from the Issue service instead (`GET /buildings/{id}/kpis`, US-25), over every issue of the building.
 */
export function computeKpis(issues: readonly Issue[], now: Date): Kpis {
  const byState = new Map<IssueState, number>();
  const byCategory = new Map<IssueCategory | null, number>();
  const byFloor = new Map<FloorLevel | null, number>();
  const ages: number[] = [];
  let open = 0;
  let awaitingTriage = 0;
  let triagePending = 0;
  let urgent = 0;
  let underWay = 0;

  for (const issue of issues) {
    bump(byState, issue.state);
    if (!isOpen(issue)) continue;
    open++;
    const age = now.getTime() - new Date(issue.createdAt).getTime();
    ages.push(age);
    bump(byCategory, issue.triage?.category ?? null);
    bump(byFloor, floorOf(issue.areaLabel));
    if (AWAITING_TRIAGE.has(issue.state)) {
      awaitingTriage++;
      if (!issue.triage && age > TRIAGE_PENDING_AFTER_MS) triagePending++;
    }
    if (UNDER_WAY.has(issue.state)) underWay++;
    if (isUrgent(issue)) urgent++;
  }

  const attention = issues
    .filter((issue) => isOpen(issue) && (isUrgent(issue) || AWAITING_TRIAGE.has(issue.state)))
    .toSorted(
      (a, b) =>
        Number(isUrgent(b)) - Number(isUrgent(a)) || new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
    )
    .slice(0, 5);

  return {
    total: issues.length,
    open,
    awaitingTriage,
    triagePending,
    urgent,
    underWay,
    resolved: byState.get("resolved") ?? 0,
    medianOpenAgeMs: median(ages),
    byState,
    byCategory,
    byFloor,
    attention,
  };
}
