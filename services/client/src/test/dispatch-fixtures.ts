import type {
  Assignment,
  Booking,
  Completion,
  CostRecord,
  EligibleContractor,
  EligibleContractors,
  Intervention,
  Proposal,
} from "@/contracts/dispatch";

/** Synthetic Dispatch answers for tests, in the wire shape (`InterventionResponse`, `BookingResponse`). */

export const WINDOW = { start: "2026-12-03T09:00:00Z", end: "2026-12-03T11:00:00Z" };

export const PROPOSAL: Proposal = {
  proposalVersion: 1,
  scopeExtract: "Replace the leaking valve under the sink.",
  window: WINDOW,
  terms: "Fixed price, materials included.",
  createdAt: "2026-11-27T10:00:00Z",
};

export function eligibleContractor(overrides: Partial<EligibleContractor> = {}): EligibleContractor {
  return {
    contractorId: "0199f2a0-0000-7000-8000-000000000401",
    displayName: "Synthetic Plumbing Co.",
    synthetic: true,
    specialisations: ["plumbing"],
    matched: ["specialisation:plumbing", "coverage:building"],
    unknown: ["price", "distance", "availability"],
    ...overrides,
  };
}

/** `GET /contractors?issueId=` for a plumbing issue in Building A: Aqua Plumbers, then Plumbing Co. */
export function eligibleContractors(overrides: Partial<EligibleContractors> = {}): EligibleContractors {
  return {
    issueId: "0199f2a1-0000-7000-8000-000000002001",
    criteria: {
      category: "plumbing",
      issueState: "triaged",
      dispatchable: true,
      eligibility: ["active", "specialisation", "coverage:building"],
      order: ["displayName", "contractorId"],
    },
    items: [
      eligibleContractor({
        contractorId: "0199f2a0-0000-7000-8000-00000000e006",
        displayName: "Synthetic Aqua Plumbers",
      }),
      eligibleContractor(),
    ],
    ...overrides,
  };
}

export function booking(overrides: Partial<Booking> = {}): Booking {
  return {
    bookingId: "0199f2a3-0000-7000-8000-000000000001",
    state: "requested",
    source: null,
    requestedWindow: WINDOW,
    bookedWindow: WINDOW,
    externalRef: null,
    reasonCode: null,
    pendingAction: "create",
    lastReconciledAt: null,
    manual: null,
    calls: [],
    createdAt: "2026-11-28T10:00:00Z",
    updatedAt: "2026-11-28T10:00:00Z",
    ...overrides,
  };
}

export function intervention(overrides: Partial<Intervention> = {}): Intervention {
  const current = overrides.booking === undefined ? booking() : overrides.booking;
  return {
    interventionId: "0199f2a2-0000-7000-8000-000000000001",
    issueId: "0199f2a1-0000-7000-8000-000000002003",
    state: "scheduling_pending",
    version: 4,
    contractor: {
      contractorId: "0199f2a0-0000-7000-8000-000000000401",
      displayName: "Synthetic Plumbing Co.",
      synthetic: true,
    },
    agreedProposalVersion: 1,
    booking: current,
    bookings: current ? [current] : [],
    cancellation: null,
    completions: [],
    costs: [],
    createdAt: "2026-11-27T10:00:00Z",
    updatedAt: "2026-11-28T10:00:00Z",
    ...overrides,
  };
}

/** A request as its contractor sees it (`AssignmentResponse`): sent, version 1 awaiting their answer. */
export function assignment(overrides: Partial<Assignment> = {}): Assignment {
  const sent: Proposal = {
    ...PROPOSAL,
    authorRole: "administrator",
    proposedCost: null,
    approvedAt: "2026-11-27T11:00:00Z",
    response: null,
  };
  return {
    interventionId: "0199f2a2-0000-7000-8000-000000000101",
    state: "sent",
    version: 2,
    contractor: {
      contractorId: "0199f2a0-0000-7000-8000-000000000401",
      displayName: "Synthetic Plumbing Co.",
      synthetic: true,
    },
    work: { category: "plumbing", urgency: "high", areaLabel: "Entrance hall" },
    awaitingResponseTo: 1,
    agreedProposalVersion: null,
    proposals: [sent],
    booking: null,
    completions: [],
    costs: [],
    updatedAt: "2026-11-27T11:00:00Z",
    ...overrides,
  };
}

/** The contractor's first completion report (`CompletionResponse`), not sent back. */
export function completion(overrides: Partial<Completion> = {}): Completion {
  return {
    number: 1,
    summary: "Replaced the valve and tested for leaks.",
    performedAt: "2026-12-03T10:30:00Z",
    reporterRole: "contractor",
    reason: null,
    reportedAt: "2026-12-03T11:00:00Z",
    reworkReason: null,
    reworkRequestedAt: null,
    ...overrides,
  };
}

/** The contractor's first cost (`CostResponse`): proposed, not confirmed. */
export function costRecord(overrides: Partial<CostRecord> = {}): CostRecord {
  return {
    number: 1,
    amount: "123.45",
    currency: "EUR",
    source: "Invoice 12",
    action: "proposed",
    reason: null,
    recordedAt: "2026-12-03T11:30:00Z",
    ...overrides,
  };
}
