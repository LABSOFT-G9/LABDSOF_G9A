import { describe, expect, it } from "vitest";
import { createMockIdentity } from "@/adapters/mock/auth-session";
import { type DispatchIssue, mockDispatchApi } from "@/adapters/mock/dispatch-api";
import { createMockRuntime } from "@/adapters/mock/runtime";
import type { DraftIntervention } from "@/contracts/dispatch";
import { type ApiError } from "@/shared/lib/errors";

const runtime = createMockRuntime({ latencyMs: 0, allowFailures: false, readSearch: () => "" });
const now = new Date("2026-11-28T12:00:00Z");
const clock = { now: () => now };
const UNIT_2B = "0199f2a1-0000-7000-8000-000000002003";
const ROOF = "0199f2a1-0000-7000-8000-000000002004";
const LIFT = "0199f2a1-0000-7000-8000-000000002006";
const inHours = (hours: number) => new Date(now.getTime() + hours * 3_600_000).toISOString();
const confirmation = {
  window: { start: inHours(30), end: inHours(32) },
  source: "email" as const,
  reason: "Agreed by email with the contractor.",
};

function world(persona: string | null = "administrator-a") {
  const identity = createMockIdentity();
  identity.set(persona);
  return mockDispatchApi(identity, runtime, clock, true);
}

const rejection = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: ApiError) => error,
  );

describe("mockDispatchApi (same rules as the Dispatch service)", () => {
  it("shows an issue's interventions to its building's administrators only", async () => {
    await expect(world().listInterventions(UNIT_2B)).resolves.toMatchObject({ items: [{ state: "booked" }] });
    for (const persona of ["administrator-b", "resident-a1", "contractor"]) {
      await expect(rejection(world(persona).listInterventions(UNIT_2B))).resolves.toMatchObject({ status: 404 });
    }
    await expect(rejection(world(null).listInterventions(UNIT_2B))).resolves.toMatchObject({ status: 401 });
    await expect(world("administrator-b").listInterventions(ROOF)).resolves.toMatchObject({
      items: [{ booking: { state: "confirmed", source: "calendar" } }],
    });
  });

  it("keeps every booking attempt, the current one last, and never sends the building", async () => {
    const [lift] = (await world().listInterventions(LIFT)).items;
    expect(lift!.state).toBe("scheduling_pending");
    expect(lift!.bookings.map((b) => [b.state, b.reasonCode])).toEqual([
      ["rejected", "slot_conflict"],
      ["failed", "retries_exhausted"],
    ]);
    expect(lift!.booking).toEqual(lift!.bookings[1]);
    expect(lift).not.toHaveProperty("buildingId");
  });

  it("confirms by hand once, and replays the answer for the same key", async () => {
    const api = world();
    const [lift] = (await api.listInterventions(LIFT)).items;
    const answer = await api.confirmManually(lift!.interventionId, lift!.version, confirmation, "k1");
    expect(answer).toEqual({
      interventionId: lift!.interventionId,
      state: "booked",
      version: 5,
      bookingState: "confirmed",
    });
    await expect(api.confirmManually(lift!.interventionId, lift!.version, confirmation, "k1")).resolves.toEqual(answer);

    const [booked] = (await api.listInterventions(LIFT)).items;
    expect(booked!.booking).toMatchObject({
      state: "confirmed",
      source: "manual",
      bookedWindow: confirmation.window,
      reasonCode: null,
      manual: { source: "email", reason: confirmation.reason },
    });
    expect(booked!.bookings).toHaveLength(2);
  });

  it("checks the fields first, then the version, then the state", async () => {
    const api = world();
    const [lift] = (await api.listInterventions(LIFT)).items;
    const id = lift!.interventionId;
    const invalid = await rejection(
      api.confirmManually(
        id,
        lift!.version,
        { window: { start: inHours(-1), end: inHours(-2) }, source: "" as never, reason: " " },
        "k2",
      ),
    );
    expect(invalid).toMatchObject({ status: 400, code: "VALIDATION_FAILED" });
    expect((invalid as ApiError).extensions["errors"]).toEqual([
      { field: "window.start", reason: "not_in_future" },
      { field: "window.end", reason: "not_after_start" },
      { field: "source", reason: "required" },
      { field: "reason", reason: "required" },
    ]);

    await expect(rejection(api.confirmManually(id, 3, confirmation, "k3"))).resolves.toMatchObject({
      status: 409,
      code: "VERSION_CONFLICT",
      extensions: { currentVersion: 4, currentState: "scheduling_pending" },
    });

    const [unit] = (await api.listInterventions(UNIT_2B)).items;
    await expect(
      rejection(api.confirmManually(unit!.interventionId, unit!.version, confirmation, "k4")),
    ).resolves.toMatchObject({ status: 409, code: "INVALID_TRANSITION", extensions: { currentState: "booked" } });
  });
});

describe("mockDispatchApi contractor selection (US-06, same rules as the Dispatch service)", () => {
  const ISSUE = "0199f2a1-0000-7000-8000-000000009001";
  const PLUMBING_CO = "0199f2a0-0000-7000-8000-000000000401";
  const AQUA_PLUMBERS = "0199f2a0-0000-7000-8000-00000000e006";
  const AQUA_REPAIRS = "0199f2a0-0000-7000-8000-00000000e004";
  const BUILDING_A = "0199f2a0-0000-7000-8000-00000000b001";

  /** A plumbing issue in Building A that Dispatch's projection holds, in `state`. */
  function selection(persona: string | null = "administrator-a", issue: Partial<DispatchIssue> = {}) {
    const identity = createMockIdentity();
    identity.set(persona);
    const known: DispatchIssue = { buildingId: BUILDING_A, state: "triaged", category: "plumbing", ...issue };
    return mockDispatchApi(identity, runtime, clock, true, async (id) => (id === ISSUE ? known : null));
  }

  const draft = (overrides: Partial<DraftIntervention> = {}): DraftIntervention => ({
    issueId: ISSUE,
    contractorId: AQUA_PLUMBERS,
    scopeExtract: "Replace the leaking valve under the sink.",
    window: { start: inHours(24), end: inHours(26) },
    terms: "Fixed price, materials included.",
    ...overrides,
  });

  it("lists only eligible contractors, by name then ID, with the criteria and the unknowns", async () => {
    const answer = await selection().listEligibleContractors(ISSUE);
    // Not Aqua Repairs (Building B only), Drain Masters (inactive), nor the electricians and lift engineers.
    expect(answer.items.map((c) => c.displayName)).toEqual(["Synthetic Aqua Plumbers", "Synthetic Plumbing Co."]);
    expect(answer.items[0]).toMatchObject({
      synthetic: true,
      matched: ["specialisation:plumbing", "coverage:building"],
      unknown: ["price", "distance", "availability"],
    });
    expect(answer.criteria).toEqual({
      category: "plumbing",
      issueState: "triaged",
      dispatchable: true,
      eligibility: ["active", "specialisation", "coverage:building"],
      order: ["displayName", "contractorId"],
    });
  });

  it("lists nobody while the category is undecided, and says whether the issue is dispatchable", async () => {
    await expect(
      selection("administrator-a", { category: null }).listEligibleContractors(ISSUE),
    ).resolves.toMatchObject({ items: [], criteria: { category: null } });
    await expect(
      selection("administrator-a", { state: "scheduled" }).listEligibleContractors(ISSUE),
    ).resolves.toMatchObject({ criteria: { dispatchable: false, issueState: "scheduled" } });
  });

  it("answers 404 to anyone but the building's administrators, and for an issue it does not know", async () => {
    for (const persona of ["administrator-b", "resident-a1", "contractor"]) {
      await expect(rejection(selection(persona).listEligibleContractors(ISSUE))).resolves.toMatchObject({
        status: 404,
      });
      await expect(rejection(selection(persona).createIntervention(draft(), "k1"))).resolves.toMatchObject({
        status: 404,
      });
    }
    await expect(rejection(selection().listEligibleContractors("unknown"))).resolves.toMatchObject({ status: 404 });
  });

  it("saves a draft awaiting approval, version 1, and lists it as the issue's intervention", async () => {
    const api = selection();
    const receipt = await api.createIntervention(draft(), "k1");
    expect(receipt).toMatchObject({
      state: "awaiting_approval",
      version: 1,
      proposalVersion: 1,
      contractorId: AQUA_PLUMBERS,
    });
    const { items } = await api.listInterventions(ISSUE);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      interventionId: receipt.interventionId,
      contractor: { contractorId: AQUA_PLUMBERS, displayName: "Synthetic Aqua Plumbers" },
      proposal: { proposalVersion: 1, scopeExtract: "Replace the leaking valve under the sink." },
      booking: null,
    });
  });

  it("replays a repeated save instead of creating a second draft, and refuses the key with another body", async () => {
    const api = selection();
    const first = await api.createIntervention(draft(), "k1");
    await expect(api.createIntervention(draft(), "k1")).resolves.toEqual(first);
    expect((await api.listInterventions(ISSUE)).items).toHaveLength(1);
    await expect(rejection(api.createIntervention(draft({ terms: "Other terms." }), "k1"))).resolves.toMatchObject({
      status: 422,
      code: "IDEMPOTENCY_KEY_REUSED",
    });
  });

  it("reports every invalid field at once", async () => {
    const error = await rejection(
      selection().createIntervention(
        draft({
          contractorId: "",
          scopeExtract: "short",
          window: { start: inHours(-1), end: inHours(-2) },
          terms: " ",
        }),
        "k1",
      ),
    );
    expect(error).toMatchObject({ status: 400 });
    expect(error!.extensions["errors"]).toEqual([
      { field: "contractorId", reason: "required" },
      { field: "scopeExtract", reason: "too_short" },
      { field: "window.start", reason: "not_in_future" },
      { field: "window.end", reason: "not_after_start" },
      { field: "terms", reason: "required" },
    ]);
  });

  it("refuses an ineligible contractor, a second active intervention and an issue that is not dispatchable", async () => {
    const api = selection();
    await expect(rejection(api.createIntervention(draft({ contractorId: AQUA_REPAIRS }), "k1"))).resolves.toMatchObject(
      {
        status: 400,
        extensions: { errors: [{ field: "contractorId", reason: "not_eligible" }] },
      },
    );
    const first = await api.createIntervention(draft(), "k2");
    await expect(rejection(api.createIntervention(draft(), "k3"))).resolves.toMatchObject({
      status: 409,
      code: "INVALID_TRANSITION",
      extensions: { activeInterventionId: first.interventionId },
    });
    await expect(
      rejection(selection("administrator-a", { state: "scheduled" }).createIntervention(draft(), "k1")),
    ).resolves.toMatchObject({ status: 409, code: "INVALID_TRANSITION", extensions: { currentState: "scheduled" } });
  });

  it("replaces the contractor of a draft against its version, and refuses a stale version", async () => {
    const api = selection();
    const { interventionId } = await api.createIntervention(draft(), "k1");
    const answer = await api.replaceContractor(interventionId, 1, PLUMBING_CO, "r1");
    expect(answer).toEqual({ interventionId, state: "awaiting_approval", version: 2, contractorId: PLUMBING_CO });
    const [current] = (await api.listInterventions(ISSUE)).items;
    expect(current!.contractor.displayName).toBe("Synthetic Plumbing Co.");
    await expect(rejection(api.replaceContractor(interventionId, 1, AQUA_PLUMBERS, "r2"))).resolves.toMatchObject({
      status: 409,
      code: "VERSION_CONFLICT",
      extensions: { currentVersion: 2 },
    });
    await expect(rejection(api.replaceContractor(interventionId, 2, AQUA_REPAIRS, "r3"))).resolves.toMatchObject({
      status: 400,
      extensions: { errors: [{ field: "contractorId", reason: "not_eligible" }] },
    });
  });

  it("does not change the contractor once the intervention left awaiting_approval", async () => {
    const [lift] = (await world().listInterventions(LIFT)).items;
    await expect(
      rejection(world().replaceContractor(lift!.interventionId, lift!.version, PLUMBING_CO, "r1")),
    ).resolves.toMatchObject({
      status: 409,
      code: "INVALID_TRANSITION",
      extensions: { currentState: "scheduling_pending" },
    });
  });
});

describe("mockDispatchApi approval and response (US-07, same rules as the Dispatch service)", () => {
  const ISSUE = "0199f2a1-0000-7000-8000-000000009002";
  const PLUMBING_CO = "0199f2a0-0000-7000-8000-000000000401";
  const AQUA_PLUMBERS = "0199f2a0-0000-7000-8000-00000000e006";
  const BUILDING_A = "0199f2a0-0000-7000-8000-00000000b001";
  const issue: DispatchIssue = {
    buildingId: BUILDING_A,
    state: "triaged",
    category: "plumbing",
    urgency: "high",
    areaLabel: "Entrance hall",
  };

  /** One mock service, and a way to act on it as each persona. */
  function world2() {
    const identity = createMockIdentity();
    const api = mockDispatchApi(identity, runtime, clock, true, async (id) => (id === ISSUE ? issue : null));
    const as = (persona: string) => {
      identity.set(persona);
      return api;
    };
    return { as };
  }

  const draft = (contractorId = PLUMBING_CO): DraftIntervention => ({
    issueId: ISSUE,
    contractorId,
    scopeExtract: "Replace the leaking valve under the sink.",
    window: { start: inHours(24), end: inHours(26) },
    terms: "Fixed price, materials included.",
  });

  async function sentRequest() {
    const w = world2();
    const { interventionId } = await w.as("administrator-a").createIntervention(draft(), "d1");
    await w.as("administrator-a").approveProposal(interventionId, 1, 1, "a1");
    return { w, interventionId };
  }

  it("approving sends the request, and only then does the contractor see it", async () => {
    const w = world2();
    const { interventionId } = await w.as("administrator-a").createIntervention(draft(), "d1");
    await expect(w.as("contractor").listAssignments()).resolves.toMatchObject({
      items: expect.not.arrayContaining([expect.objectContaining({ interventionId })]),
    });
    await expect(rejection(w.as("contractor").getAssignment(interventionId))).resolves.toMatchObject({ status: 404 });

    await expect(w.as("administrator-a").approveProposal(interventionId, 1, 1, "a1")).resolves.toEqual({
      interventionId,
      state: "sent",
      version: 2,
      approvedProposalVersion: 1,
    });
    const request = await w.as("contractor").getAssignment(interventionId);
    expect(request).toMatchObject({
      state: "sent",
      awaitingResponseTo: 1,
      work: { category: "plumbing", urgency: "high", areaLabel: "Entrance hall" },
    });
    // The contractor is never told the issue, the building or the report.
    expect(request).not.toHaveProperty("issueId");
    expect(request).not.toHaveProperty("buildingId");
  });

  it("refuses to send to a contractor without an account, a stale version and a version that is not current", async () => {
    const w = world2();
    const { interventionId } = await w.as("administrator-a").createIntervention(draft(AQUA_PLUMBERS), "d1");
    await expect(rejection(w.as("administrator-a").approveProposal(interventionId, 1, 1, "a1"))).resolves.toMatchObject(
      {
        status: 422,
        code: "CONTRACTOR_HAS_NO_ACCOUNT",
      },
    );
    await expect(rejection(w.as("administrator-a").approveProposal(interventionId, 9, 1, "a2"))).resolves.toMatchObject(
      {
        status: 409,
        code: "VERSION_CONFLICT",
      },
    );
    await expect(rejection(w.as("administrator-a").approveProposal(interventionId, 1, 2, "a3"))).resolves.toMatchObject(
      {
        status: 400,
        extensions: { errors: [{ field: "proposalVersion", reason: "not_current" }] },
      },
    );
  });

  it("the contractor accepts: the terms are agreed and a booking is requested", async () => {
    const { w, interventionId } = await sentRequest();
    await expect(
      w.as("contractor").respond(interventionId, 2, { proposalVersion: 1, decision: "accept" }, "r1"),
    ).resolves.toMatchObject({ state: "scheduling_pending", version: 3 });
    const [current] = (await w.as("administrator-a").listInterventions(ISSUE)).items;
    expect(current).toMatchObject({
      state: "scheduling_pending",
      agreedProposalVersion: 1,
      booking: { state: "requested" },
    });
    expect(current!.proposals![0]!.response).toMatchObject({ decision: "accept" });
  });

  it("the contractor declines with a reason, and the issue may get another intervention", async () => {
    const { w, interventionId } = await sentRequest();
    await w
      .as("contractor")
      .respond(
        interventionId,
        2,
        { proposalVersion: 1, decision: "decline", reasonCode: "unavailable", note: "Away." },
        "r1",
      );
    const [current] = (await w.as("administrator-a").listInterventions(ISSUE)).items;
    expect(current).toMatchObject({ state: "declined" });
    expect(current!.proposals![0]!.response).toMatchObject({
      decision: "decline",
      reasonCode: "unavailable",
      note: "Away.",
    });
    await expect(w.as("administrator-a").createIntervention(draft(), "d2")).resolves.toMatchObject({
      state: "awaiting_approval",
    });
  });

  it("a counterproposal is a new version for approval, and approving it agrees the terms", async () => {
    const { w, interventionId } = await sentRequest();
    const counter = {
      proposalVersion: 1,
      decision: "counterpropose" as const,
      window: { start: inHours(48), end: inHours(50) },
      terms: "Two days later; parts on order.",
      proposedCost: { amount: "120.00", currency: "EUR" },
    };
    await expect(w.as("contractor").respond(interventionId, 2, counter, "r1")).resolves.toMatchObject({
      state: "awaiting_approval",
      proposalVersion: 2,
    });
    const [current] = (await w.as("administrator-a").listInterventions(ISSUE)).items;
    expect(current!.proposal).toMatchObject({
      proposalVersion: 2,
      authorRole: "contractor",
      scopeExtract: "Replace the leaking valve under the sink.",
      proposedCost: { amount: "120.00", currency: "EUR" },
    });
    await expect(w.as("administrator-a").approveProposal(interventionId, 3, 2, "a2")).resolves.toMatchObject({
      state: "scheduling_pending",
    });
  });

  it("checks every field of the decision at once, and answers only the version that awaits an answer", async () => {
    const { w, interventionId } = await sentRequest();
    const error = await rejection(
      w.as("contractor").respond(
        interventionId,
        2,
        {
          proposalVersion: 1,
          decision: "counterpropose",
          window: { start: inHours(-1), end: inHours(-2) },
          terms: " ",
          proposedCost: { amount: "12.345", currency: "EUR" },
        },
        "r1",
      ),
    );
    expect(error!.extensions["errors"]).toEqual([
      { field: "terms", reason: "required" },
      { field: "window.start", reason: "not_in_future" },
      { field: "window.end", reason: "not_after_start" },
      { field: "proposedCost.amount", reason: "invalid_format" },
    ]);
    await expect(
      rejection(w.as("contractor").respond(interventionId, 2, { proposalVersion: 2, decision: "accept" }, "r2")),
    ).resolves.toMatchObject({
      status: 400,
      extensions: { errors: [{ field: "proposalVersion", reason: "not_current" }] },
    });
  });

  it("new terms make a new version for approval, and the contractor can no longer answer the old one", async () => {
    const { w, interventionId } = await sentRequest();
    const terms = {
      scopeExtract: "Replace the valve and the hose.",
      window: { start: inHours(30), end: inHours(32) },
      terms: "New price.",
    };
    await expect(w.as("administrator-a").changeTerms(interventionId, 2, terms, "t1")).resolves.toMatchObject({
      state: "awaiting_approval",
      proposalVersion: 2,
    });
    await expect(
      rejection(w.as("contractor").respond(interventionId, 3, { proposalVersion: 1, decision: "accept" }, "r1")),
    ).resolves.toMatchObject({ status: 409, code: "INVALID_TRANSITION" });
    // Sent once: the contractor can no longer be changed.
    await expect(
      rejection(w.as("administrator-a").replaceContractor(interventionId, 3, AQUA_PLUMBERS, "c1")),
    ).resolves.toMatchObject({ status: 422, code: "CONTRACTOR_ALREADY_CONTACTED" });
  });

  it("only the assigned contractor answers", async () => {
    const { w, interventionId } = await sentRequest();
    for (const persona of ["administrator-a", "resident-a1", "administrator-b"]) {
      await expect(
        rejection(w.as(persona).respond(interventionId, 2, { proposalVersion: 1, decision: "accept" }, "r1")),
      ).resolves.toMatchObject({ status: 404 });
    }
    await expect(w.as("administrator-a").listAssignments()).resolves.toEqual({ items: [] });
  });
});
