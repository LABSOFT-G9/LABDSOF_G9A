import { describe, expect, it } from "vitest";
import type { Issue, IssueCategory, IssueUrgency, TriageDecision } from "@/contracts/issue";
import { computeKpis } from "@/features/dashboard/kpis";

const NOW = new Date("2026-12-01T12:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();

const issue = (over: Partial<Issue> & Pick<Issue, "issueId" | "state">): Issue => ({
  buildingId: "b1",
  buildingName: "Synthetic Building A",
  areaLabel: "Entrance hall",
  version: 1,
  createdAt: hoursAgo(1),
  triage: null,
  suggestion: null,
  ...over,
});

const triage = (urgency: IssueUrgency, category: IssueCategory = "plumbing"): TriageDecision => ({
  category,
  urgency,
  reason: null,
  decidedAt: hoursAgo(1),
  decisionSource: "human",
});

describe("computeKpis", () => {
  const issues: Issue[] = [
    issue({ issueId: "new", state: "received", createdAt: new Date(NOW.getTime() - 60_000).toISOString() }),
    issue({ issueId: "stale", state: "received", createdAt: hoursAgo(5), areaLabel: "Garage level -1" }),
    issue({ issueId: "urgent", state: "triaged", triage: triage("critical"), areaLabel: "Unit 2B" }),
    issue({
      issueId: "booked",
      state: "scheduled",
      triage: triage("normal"),
      createdAt: hoursAgo(3),
    }),
    issue({ issueId: "done", state: "resolved", triage: triage("low"), createdAt: hoursAgo(48) }),
    issue({ issueId: "dropped", state: "cancelled" }),
  ];
  const kpis = computeKpis(issues, NOW);

  it("counts open, untriaged, overdue, urgent, under way and resolved issues", () => {
    expect(kpis).toMatchObject({
      total: 6,
      open: 4,
      awaitingTriage: 2,
      triagePending: 1,
      urgent: 1,
      underWay: 1,
      resolved: 1,
    });
  });

  it("takes the median age of the open issues only", () => {
    // Open ages: 1 min, 1 h, 3 h, 5 h → median (1 h + 3 h) / 2 = 2 h.
    expect(kpis.medianOpenAgeMs).toBe(2 * 3_600_000);
    expect(computeKpis([], NOW).medianOpenAgeMs).toBeNull();
  });

  it("groups open issues by category and by floor", () => {
    expect(kpis.byCategory.get(null)).toBe(2);
    expect(kpis.byCategory.get("plumbing")).toBe(2);
    expect(kpis.byFloor.get(-1)).toBe(1);
    expect(kpis.byFloor.get(2)).toBe(1);
    expect(kpis.byFloor.get(0)).toBe(2);
    expect(kpis.byState.get("cancelled")).toBe(1);
  });

  it("lists urgent issues first, then the longest waiting for triage", () => {
    expect(kpis.attention.map((i) => i.issueId)).toEqual(["urgent", "stale", "new"]);
  });

  it("treats a critical-check signal as urgent before any triage", () => {
    const flagged = issue({
      issueId: "gas",
      state: "received",
      criticalCheck: { status: "completed", signals: [{ code: "gas_smell" } as never] },
    });
    expect(computeKpis([flagged], NOW).urgent).toBe(1);
  });
});
