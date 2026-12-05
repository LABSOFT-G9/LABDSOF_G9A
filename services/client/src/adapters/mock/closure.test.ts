import { describe, expect, it } from "vitest";
import { createMockIdentity } from "@/adapters/mock/auth-session";
import { MOCK_CANCELLATION_MS, mockDispatchApi } from "@/adapters/mock/dispatch-api";
import { createMockEvents } from "@/adapters/mock/events";
import { mockIssueApi } from "@/adapters/mock/issue-api";
import { createMockRuntime } from "@/adapters/mock/runtime";
import type { ApiError } from "@/shared/lib/errors";

/** US-09: the mock Issue and the mock Dispatch together, with the rules of #182 and #162. */

const runtime = createMockRuntime({ latencyMs: 0, allowFailures: false, readSearch: () => "" });
const UNIT_2B = "0199f2a1-0000-7000-8000-000000002003"; // Building A, scheduled; visit confirmed by hand
const ROOF = "0199f2a1-0000-7000-8000-000000002004"; // Building B, in progress; visit confirmed by the calendar
const ENTRANCE = "0199f2a1-0000-7000-8000-000000002001"; // Building A, in triage, Resident A1's
const REASON = "Agreed with the building's board.";

function world() {
  let now = new Date("2026-11-28T12:00:00Z");
  const clock = { now: () => now };
  const identity = createMockIdentity();
  const events = createMockEvents();
  const issues = mockIssueApi(identity, runtime, clock, true, events);
  const dispatch = mockDispatchApi(identity, runtime, clock, true, undefined, events);
  return {
    as: (persona: string) => {
      identity.set(persona);
      return { issues, dispatch };
    },
    advance: (ms: number) => (now = new Date(now.getTime() + ms)),
    report: async (issueId: string) => {
      const { interventionId, version } = (await dispatch.listInterventions(issueId)).items[0]!;
      const done = { summary: "Replaced the valve.", performedAt: now.toISOString(), reason: "Reported by phone." };
      return dispatch.reportCompletion(interventionId, version, done, "report");
    },
  };
}

const rejection = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: ApiError) => error,
  );

describe("mock closure (same rules as Issue and Dispatch)", () => {
  it("validates only once the completion report reached the issue, and closes the intervention with it", async () => {
    const { as, report } = world();
    const { issues, dispatch } = as("administrator-a");
    const { version } = await issues.getIssue(UNIT_2B);
    const early = await rejection(issues.closeIssue(UNIT_2B, version, { kind: "validated" }, "early"));
    expect(early).toMatchObject({ code: "INVALID_TRANSITION", extensions: { currentState: "scheduled" } });

    await report(UNIT_2B);
    const awaiting = await issues.getIssue(UNIT_2B);
    expect(awaiting).toMatchObject({ state: "awaiting_validation", version: version + 1 });
    const closed = await issues.closeIssue(UNIT_2B, awaiting.version, { kind: "validated" }, "k1");
    expect(closed).toEqual({
      issueId: UNIT_2B,
      state: "resolved",
      version: awaiting.version + 1,
      kind: "validated",
      reasonCode: null,
    });
    await expect(issues.closeIssue(UNIT_2B, awaiting.version, { kind: "validated" }, "k1")).resolves.toEqual(closed);
    expect((await dispatch.listInterventions(UNIT_2B)).items[0]!.state).toBe("closed");
  });

  it("follows rework back to in progress", async () => {
    const { as, report } = world();
    const { issues, dispatch } = as("administrator-a");
    const { interventionId, version } = await report(UNIT_2B);
    await dispatch.requestRework(interventionId, version, "It still drips.", "k1");
    await expect(issues.getIssue(UNIT_2B)).resolves.toMatchObject({ state: "in_progress" });
  });

  it("cancels a visit confirmed by hand at once, so the issue can be reopened", async () => {
    const { as } = world();
    const { issues, dispatch } = as("administrator-a");
    const { version } = await issues.getIssue(UNIT_2B);
    const closed = await issues.closeIssue(UNIT_2B, version, { kind: "manual", reason: REASON }, "k1");
    expect((await dispatch.listInterventions(UNIT_2B)).items[0]).toMatchObject({
      state: "cancelled",
      cancellation: { reasonCode: "issue_resolved" },
      booking: { state: "cancelled" },
    });
    // Dispatch's cancellation is history only: a closed issue never moves.
    await expect(issues.getIssue(UNIT_2B)).resolves.toMatchObject({ state: "resolved", version: closed.version });
    expect((await issues.getHistory(UNIT_2B)).items.at(-1)).toMatchObject({
      type: "intervention_cancelled",
      applied: false,
    });
    const reopening = { reasonCode: "problem_returned", reason: REASON } as const;
    await expect(issues.reopenIssue(UNIT_2B, closed.version, reopening, "k2")).resolves.toMatchObject({
      state: "in_triage",
      reasonCode: "problem_returned",
    });
  });

  it("keeps a visit at the calendar pending, and refuses to reopen until it is cancelled", async () => {
    const { as, advance } = world();
    const { issues, dispatch } = as("administrator-b");
    const { version } = await issues.getIssue(ROOF);
    const closed = await issues.closeIssue(ROOF, version, { kind: "manual", reason: REASON }, "k1");
    expect((await dispatch.listInterventions(ROOF)).items[0]).toMatchObject({
      state: "cancellation_pending",
      booking: { state: "confirmed", pendingAction: "cancel" },
    });
    const reopen = (key: string) =>
      issues.reopenIssue(ROOF, closed.version, { reasonCode: "other", reason: REASON }, key);
    expect(await rejection(reopen("k2"))).toMatchObject({ status: 409, code: "INTERVENTION_ENDING" });

    advance(MOCK_CANCELLATION_MS);
    expect((await dispatch.listInterventions(ROOF)).items[0]).toMatchObject({
      state: "cancelled",
      booking: { state: "cancelled", pendingAction: null },
    });
    await expect(reopen("k3")).resolves.toMatchObject({ state: "in_triage" });
  });

  it("cancels for good", async () => {
    const { as } = world();
    const { issues } = as("administrator-a");
    const { version } = await issues.getIssue(ENTRANCE);
    const cancelled = await issues.cancelIssue(ENTRANCE, version, "A duplicate.", "k1");
    expect(cancelled).toMatchObject({ state: "cancelled", kind: null });
    const reopening = { reasonCode: "closed_by_mistake", reason: REASON } as const;
    const refused = await rejection(issues.reopenIssue(ENTRANCE, cancelled.version, reopening, "k2"));
    expect(refused).toMatchObject({ code: "INVALID_TRANSITION", extensions: { currentState: "cancelled" } });
  });

  it("checks who, then every field, then the version", async () => {
    const { as } = world();
    const { issues } = as("administrator-a");
    const bad = { reasonCode: "because" as "other", reason: " " };
    expect(await rejection(issues.reopenIssue(UNIT_2B, 999, bad, "k1"))).toMatchObject({
      status: 400,
      extensions: {
        errors: [
          { field: "reasonCode", reason: "invalid" },
          { field: "reason", reason: "required" },
        ],
      },
    });
    const manual = { kind: "manual", reason: REASON } as const;
    expect(await rejection(issues.closeIssue(UNIT_2B, 999, manual, "k2"))).toMatchObject({ code: "VERSION_CONFLICT" });
    as("resident-a1");
    expect(await rejection(issues.closeIssue(UNIT_2B, 999, { kind: "manual" }, "k3"))).toMatchObject({ status: 403 });
    as("administrator-b");
    expect(await rejection(issues.cancelIssue(UNIT_2B, 999, "", "k4"))).toMatchObject({ status: 404 });
  });

  it("shows residents the closure, without its reason or kind", async () => {
    const { as } = world();
    const { issues } = as("administrator-a");
    const { version } = await issues.getIssue(UNIT_2B);
    await issues.closeIssue(UNIT_2B, version, { kind: "manual", reason: REASON }, "k1");
    const closure = async () => (await issues.getHistory(UNIT_2B)).items.find((e) => e.type === "issue_resolved");
    await expect(closure()).resolves.toMatchObject({ reason: REASON, code: "manual" });
    as("resident-a1");
    await expect(closure()).resolves.toMatchObject({ visibility: "public", reason: null, code: null });
  });
});
