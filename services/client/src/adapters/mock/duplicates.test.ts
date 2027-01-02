import { describe, expect, it } from "vitest";
import { createMockIdentity } from "@/adapters/mock/auth-session";
import { mockIssueApi } from "@/adapters/mock/issue-api";
import { createMockRuntime } from "@/adapters/mock/runtime";
import type { ApiError } from "@/shared/lib/errors";

/** US-05: the mock Issue service decides about two issues with the rules of the real one. */

const runtime = createMockRuntime({ latencyMs: 0, allowFailures: false, readSearch: () => "" });
const LEAK = "0199f2a1-0000-7000-8000-000000002007"; // Building A's stairwell, Resident A1's
const SAME_LEAK = "0199f2a1-0000-7000-8000-000000002008"; // Building A's stairwell, Resident A2's
const ROOF = "0199f2a1-0000-7000-8000-000000002004"; // Building B
const REASON = "The caretaker saw one leak.";

function world() {
  const identity = createMockIdentity();
  const issues = mockIssueApi(identity, runtime, { now: () => new Date("2026-12-20T12:00:00Z") }, true);
  return (persona: string) => {
    identity.set(persona);
    return issues;
  };
}
const rejection = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: ApiError) => error,
  );
const decision = (action: "confirm" | "reject" | "undo", otherVersion = 2, otherIssueId = SAME_LEAK) => ({
  otherIssueId,
  otherVersion,
  action,
  reason: REASON,
});

describe("mock duplicates (same rules as Issue)", () => {
  it("suggests the pair from either side until it is decided, and again once that is undone", async () => {
    const issues = world()("administrator-a");
    const before = await issues.getDuplicates(LEAK);
    expect(before.candidates).toMatchObject([
      {
        issueId: SAME_LEAK,
        version: 2,
        hoursApart: 7,
        sameCategory: true,
        sharedWords: ["water", "dripping", "ceiling"],
      },
    ]);
    expect((await issues.getDuplicates(SAME_LEAK)).candidates).toMatchObject([{ issueId: LEAK }]);

    const linked = await issues.associate(LEAK, 2, decision("confirm"), "k1");
    expect(linked).toEqual({ issueId: LEAK, version: 3, otherIssueId: SAME_LEAK, otherVersion: 3, status: "linked" });
    await expect(issues.associate(LEAK, 2, decision("confirm"), "k1")).resolves.toEqual(linked);
    for (const [one, other] of [
      [LEAK, SAME_LEAK],
      [SAME_LEAK, LEAK],
    ] as const) {
      const review = await issues.getDuplicates(one);
      expect(review.candidates).toEqual([]);
      expect(review.associations).toMatchObject([{ issueId: other, version: 3, status: "linked", reason: REASON }]);
      expect((await issues.getIssue(one)).state).toBe("triaged");
      expect((await issues.getHistory(one)).items.at(-1)).toMatchObject({
        type: "duplicate_linked",
        visibility: "internal",
        relatedIssueId: other,
      });
    }

    await issues.associate(SAME_LEAK, 3, decision("undo", 3, LEAK), "k2");
    const undone = await issues.getDuplicates(LEAK);
    expect(undone.candidates).toHaveLength(1);
    expect(undone.associations).toEqual([]);
  });

  it("refuses stale versions, a second decision and an undo of nothing", async () => {
    const issues = world()("administrator-a");
    expect(await rejection(issues.associate(LEAK, 1, decision("confirm"), "a"))).toMatchObject({
      code: "VERSION_CONFLICT",
    });
    expect(await rejection(issues.associate(LEAK, 2, decision("confirm", 1), "b"))).toMatchObject({
      code: "VERSION_CONFLICT",
    });
    expect(await rejection(issues.associate(LEAK, 2, decision("undo"), "c"))).toMatchObject({
      code: "ASSOCIATION_CONFLICT",
      extensions: { currentStatus: null },
    });
    await issues.associate(LEAK, 2, decision("reject"), "d");
    expect(await rejection(issues.associate(LEAK, 3, decision("confirm", 3), "e"))).toMatchObject({
      code: "ASSOCIATION_CONFLICT",
      extensions: { currentStatus: "rejected" },
    });
    expect(await rejection(issues.associate(LEAK, 3, { ...decision("undo", 3), reason: " " }, "f"))).toMatchObject({
      status: 400,
      extensions: { errors: [{ field: "reason", reason: "required" }] },
    });
  });

  it("answers administrators of the building only, and never about another building's issue", async () => {
    const as = world();
    expect(await rejection(as("resident-a1").getDuplicates(LEAK))).toMatchObject({ status: 403 });
    expect(await rejection(as("resident-b1").getDuplicates(LEAK))).toMatchObject({ status: 404 });
    expect(await rejection(as("administrator-b").associate(LEAK, 2, decision("confirm"), "k"))).toMatchObject({
      status: 404,
    });
    expect(await rejection(as("administrator-a").associate(LEAK, 2, decision("confirm", 7, ROOF), "k"))).toMatchObject({
      status: 404,
    });
  });
});
