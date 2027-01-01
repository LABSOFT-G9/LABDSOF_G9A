import type { MockIdentity } from "@/adapters/mock/auth-session";
import { BUILDINGS, seedIssues } from "@/adapters/mock/data";
import { createMockEvents, type MockEvent, type MockEvents } from "@/adapters/mock/events";
import type { MockRuntime } from "@/adapters/mock/runtime";
import {
  type Assignment,
  type Booking,
  type BookingCommandResult,
  DECLINE_NOTE_MAX,
  DeclineReasonSchema,
  type ContractorReplaced,
  COMPLETION_SUMMARY_MAX,
  COMPLETION_SUMMARY_MIN,
  COST_REASON_MAX,
  COST_SOURCE_MAX,
  costAmountViolation,
  type CostRecorded,
  type DraftReceipt,
  EXECUTION_REASON_MAX,
  type ExecutionResult,
  type EligibleContractor,
  type Intervention,
  MANUAL_REASON_MAX,
  type Proposal,
  type ProposalApproved,
  ResponseDecisionSchema,
  type ResponseRecorded,
  type TermsChanged,
  ManualConfirmationSchema,
  SCOPE_MAX,
  SCOPE_MIN,
  TERMINAL_INTERVENTION_STATES,
  TERMS_MAX,
  TERMS_MIN,
  textViolation,
  type Window,
} from "@/contracts/dispatch";
import { codePointLength, type IssueState } from "@/contracts/issue";
import type { Session } from "@/ports/auth-session";
import type { Clock } from "@/ports/clock";
import type { DispatchApi } from "@/ports/dispatch-api";
import { ApiError } from "@/shared/lib/errors";

/**
 * An intervention as the mock Dispatch service stores it: with what the administrator's answer does not carry, its
 * building, the work the contractor is shown, and whether the request was ever sent to the contractor.
 */
/** How long the mock calendar takes to cancel a booking: long enough to see the pending cancellation. */
export const MOCK_CANCELLATION_MS = 15_000;

interface InterventionRecord extends Intervention {
  readonly buildingId: string;
  readonly work: Assignment["work"];
  readonly contacted: boolean;
  readonly proposals: Proposal[];
}

const interventionId = (suffix: string) => `0199f2a2-0000-7000-8000-${suffix}`;
const bookingId = (suffix: string) => `0199f2a3-0000-7000-8000-${suffix}`;
const issueId = (suffix: string) => `0199f2a1-0000-7000-8000-${suffix}`;
const CONTRACTOR = {
  contractorId: "0199f2a0-0000-7000-8000-000000000401",
  displayName: "Synthetic Plumbing Co.",
  synthetic: true,
};

const notFound = () => new ApiError(404, "NOT_FOUND", "Not found.", "mock-correlation-id");

/** A contractor of the mock catalogue: what Dispatch's `contractors`, specialisations and coverage tables hold. */
interface CatalogueEntry {
  readonly contractorId: string;
  readonly displayName: string;
  readonly active: boolean;
  readonly specialisations: readonly string[];
  readonly buildingIds: readonly string[];
}

const catalogueId = (suffix: string) => `0199f2a0-0000-7000-8000-00000000${suffix}`;

/**
 * The synthetic catalogue of Dispatch's seed (services/dispatch/src/main/resources/db/seed/R__synthetic_fixtures.sql),
 * same names, trades and coverage. Synthetic Plumbing Co. keeps the mock contractor persona's ID (`…0401`), so the
 * contractor persona is the one selected; the others keep the seed's IDs. For a plumbing issue in Building A, Aqua
 * Plumbers then Plumbing Co. are eligible; Aqua Repairs (Building B only) and Drain Masters (inactive) are not.
 */
export const CATALOGUE: readonly CatalogueEntry[] = [
  {
    contractorId: CONTRACTOR.contractorId,
    displayName: "Synthetic Plumbing Co.",
    active: true,
    specialisations: ["plumbing"],
    buildingIds: [BUILDINGS.a.buildingId, BUILDINGS.b.buildingId],
  },
  {
    contractorId: catalogueId("e002"),
    displayName: "Synthetic Electrical Services",
    active: true,
    specialisations: ["electrical"],
    buildingIds: [BUILDINGS.a.buildingId],
  },
  {
    contractorId: catalogueId("e003"),
    displayName: "Synthetic Lift Maintenance",
    active: true,
    specialisations: ["lift"],
    buildingIds: [BUILDINGS.a.buildingId, BUILDINGS.b.buildingId],
  },
  {
    contractorId: catalogueId("e004"),
    displayName: "Synthetic Aqua Repairs",
    active: true,
    specialisations: ["plumbing"],
    buildingIds: [BUILDINGS.b.buildingId],
  },
  {
    contractorId: catalogueId("e005"),
    displayName: "Synthetic Drain Masters",
    active: false,
    specialisations: ["plumbing"],
    buildingIds: [BUILDINGS.a.buildingId],
  },
  {
    contractorId: catalogueId("e006"),
    displayName: "Synthetic Aqua Plumbers",
    active: true,
    specialisations: ["plumbing"],
    buildingIds: [BUILDINGS.a.buildingId],
  },
];

/** `ContractorEligibility` in services/dispatch: what every listed contractor meets, the order, and the unknowns. */
const ELIGIBILITY = ["active", "specialisation", "coverage:building"];
const ORDER = ["displayName", "contractorId"];
const UNKNOWN = ["price", "distance", "availability"];

/** The issue as Dispatch's projection of Issue's events holds it (`ProjectedIssue`). */
export interface DispatchIssue {
  readonly buildingId: string;
  readonly state: IssueState;
  /** The decided category; `null` while undecided. */
  readonly category: string | null;
  /** The decided urgency; `null` while undecided. */
  readonly urgency?: string | null;
  /** The area's label, the only place the contractor is told about. */
  readonly areaLabel?: string;
}

/**
 * How the mock Dispatch learns an issue, in place of Issue's events: `null` when it does not know it. The container
 * reads the Issue port, so an issue triaged on screen becomes dispatchable; on its own, the mock reads the seed.
 */
export type IssueLookup = (issueId: string) => Promise<DispatchIssue | null>;

function seedLookup(now: Date): IssueLookup {
  const issues = seedIssues(now);
  return async (id) => {
    const issue = issues.find((i) => i.issueId === id);
    return issue
      ? {
          buildingId: issue.buildingId,
          state: issue.state,
          category: issue.triage?.category ?? null,
          urgency: issue.triage?.urgency ?? null,
          areaLabel: issue.areaLabel,
        }
      : null;
  };
}

/** `IssueState.isDispatchable` in services/issue: an intervention may be created now. */
const isDispatchable = (state: IssueState) => state === "triaged" || state === "in_coordination";

const isEligible = (entry: CatalogueEntry, issue: DispatchIssue) =>
  entry.active &&
  issue.category !== null &&
  entry.specialisations.includes(issue.category) &&
  entry.buildingIds.includes(issue.buildingId);

const byOrder = (a: CatalogueEntry, b: CatalogueEntry) =>
  a.displayName.localeCompare(b.displayName) || a.contractorId.localeCompare(b.contractorId);

const CANONICAL_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const validationFailed = (errors: { field: string; reason: string }[]) =>
  new ApiError(400, "VALIDATION_FAILED", "The request is not valid.", "mock-correlation-id", { errors });

/** Only these catalogue contractors have a login (the seed links Synthetic Plumbing Co. to the contractor account). */
const HAS_ACCOUNT = new Set([CONTRACTOR.contractorId]);

/** `ProposalFields.cost`: a decimal with at most two decimals, greater than zero, at most 9,999,999.99, in EUR. */
const AMOUNT = /^[0-9]{1,7}(\.[0-9]{1,2})?$/;

/** The proposal versions a contractor sees: the ones sent to them, and their own counterproposals. */
const sentOrOwn = (proposal: Proposal) => proposal.approvedAt != null || proposal.authorRole === "contractor";

/**
 * The bookings of the mock issues (`seedIssues`): "Unit 2B" confirmed by hand after a failed request, "Roof terrace"
 * confirmed by the calendar, and "Lift lobby" waiting for a manual confirmation after a conflict and exhausted retries.
 */
export function seedInterventions(now: Date): InterventionRecord[] {
  const at = (hours: number) => new Date(now.getTime() - hours * 3_600_000).toISOString();
  const window = (inHours: number): Window => ({
    start: new Date(now.getTime() + inHours * 3_600_000).toISOString(),
    end: new Date(now.getTime() + (inHours + 2) * 3_600_000).toISOString(),
  });
  const booking = (suffix: string, rest: Partial<Booking> & Pick<Booking, "state">): Booking => ({
    bookingId: bookingId(suffix),
    source: null,
    requestedWindow: window(48),
    bookedWindow: window(48),
    externalRef: null,
    reasonCode: null,
    pendingAction: null,
    lastReconciledAt: null,
    manual: null,
    calls: [],
    createdAt: at(50),
    updatedAt: at(40),
    ...rest,
  });
  const issues = seedIssues(now);
  /** The agreed terms of a seeded intervention: version 1, the administrator's, approved and accepted. */
  const agreed = (createdHoursAgo: number, booked: Booking): Proposal => ({
    proposalVersion: 1,
    authorRole: "administrator",
    scopeExtract: "Inspect the fault and repair it, leaving the area safe and clean.",
    window: booked.requestedWindow,
    terms: "Fixed price agreed before the visit; materials included.",
    proposedCost: null,
    createdAt: at(createdHoursAgo),
    approvedAt: at(createdHoursAgo - 0.5),
    response: {
      decision: "accept",
      reasonCode: null,
      note: null,
      counterProposalVersion: null,
      respondedAt: at(createdHoursAgo - 1),
    },
  });
  const record = (
    rest: Omit<
      InterventionRecord,
      | "bookings"
      | "contractor"
      | "cancellation"
      | "work"
      | "contacted"
      | "proposal"
      | "proposals"
      | "approvedProposalVersion"
      | "completions"
      | "costs"
    >,
  ): InterventionRecord => {
    const issue = issues.find((i) => i.issueId === rest.issueId)!;
    const proposal = agreed((now.getTime() - Date.parse(rest.createdAt)) / 3_600_000, rest.booking!);
    return {
      contractor: CONTRACTOR,
      cancellation: null,
      work: {
        category: issue.triage?.category ?? null,
        urgency: issue.triage?.urgency ?? null,
        areaLabel: issue.areaLabel,
      },
      contacted: true,
      proposal,
      proposals: [proposal],
      approvedProposalVersion: 1,
      completions: [],
      costs: [],
      ...rest,
      bookings: rest.booking ? [rest.booking] : [],
    };
  };

  const unitBooking = booking("000000000001", {
    state: "confirmed",
    source: "manual",
    bookedWindow: window(46),
    manual: { source: "phone", reason: "Agreed by phone after the calendar was unavailable.", confirmedAt: at(40) },
    calls: [
      { action: "create", outcome: "unavailable", at: at(49) },
      { action: "create", outcome: "unavailable", at: at(48) },
    ],
  });
  const roofBooking = booking("000000000002", {
    state: "confirmed",
    source: "calendar",
    requestedWindow: window(-2),
    bookedWindow: window(-2),
    externalRef: "CAL-SYN-0002",
    lastReconciledAt: at(3),
    calls: [{ action: "create", outcome: "confirmed", at: at(26) }],
    createdAt: at(27),
    updatedAt: at(26),
  });
  const liftRejected = booking("000000000003", {
    state: "rejected",
    reasonCode: "slot_conflict",
    calls: [{ action: "create", outcome: "conflict", at: at(16.5) }],
    createdAt: at(17),
    updatedAt: at(16.5),
  });
  const liftFailed = booking("000000000004", {
    state: "failed",
    reasonCode: "retries_exhausted",
    calls: [
      { action: "create", outcome: "unavailable", at: at(2) },
      { action: "create", outcome: "unavailable", at: at(1.9) },
      { action: "create", outcome: "unavailable", at: at(1.8) },
      { action: "create", outcome: "unavailable", at: at(1.6) },
      { action: "create", outcome: "unavailable", at: at(1.3) },
    ],
    createdAt: at(2),
    updatedAt: at(1.3),
  });

  return [
    record({
      interventionId: interventionId("000000000001"),
      issueId: issueId("000000002003"),
      buildingId: BUILDINGS.a.buildingId,
      state: "booked",
      version: 5,
      agreedProposalVersion: 1,
      booking: unitBooking,
      createdAt: at(62),
      updatedAt: at(40),
    }),
    record({
      interventionId: interventionId("000000000002"),
      issueId: issueId("000000002004"),
      buildingId: BUILDINGS.b.buildingId,
      state: "in_progress",
      version: 6,
      agreedProposalVersion: 1,
      booking: roofBooking,
      createdAt: at(28.5),
      updatedAt: at(2),
    }),
    {
      ...record({
        interventionId: interventionId("000000000003"),
        issueId: issueId("000000002006"),
        buildingId: BUILDINGS.a.buildingId,
        state: "scheduling_pending",
        version: 4,
        agreedProposalVersion: 1,
        booking: liftFailed,
        createdAt: at(18.5),
        updatedAt: at(1.3),
      }),
      bookings: [liftRejected, liftFailed],
    },
  ];
}

/**
 * In-memory Dispatch service for the contractor selection (US-06) and booking (US-08) screens. Applies the same rules
 * as the real one (services/dispatch README, "API", "Contractor selection" and "Booking"): only an administrator of the
 * issue's building sees its contractors and interventions (`404` for anyone else); a command is checked field by field
 * (`400`), then against the version (`409 VERSION_CONFLICT`) and the state (`409 INVALID_TRANSITION`); eligibility is
 * checked again on every save (`400 not_eligible`); and a repeated key replays the first answer.
 */
export function mockDispatchApi(
  identity: MockIdentity,
  runtime: MockRuntime,
  clock: Clock,
  /** Auth is mocked too: no persona means no session, as a real service would answer 401. */
  authIsMocked: boolean,
  lookupIssue: IssueLookup = seedLookup(clock.now()),
  /** Issue's closures in, and the events Issue shows out. */
  events: MockEvents = createMockEvents(),
): DispatchApi {
  const interventions: InterventionRecord[] = seedInterventions(clock.now());
  const replays = new Map<string, { body: string; answer: unknown }>();
  let drafted = 0;

  /** Replaces an intervention and the latest booking it carries. */
  function end(record: InterventionRecord, changes: Partial<Intervention>, booking?: Partial<Booking>) {
    const updatedAt = clock.now().toISOString();
    const latest = record.booking && booking ? { ...record.booking, ...booking, updatedAt } : record.booking;
    interventions[interventions.findIndex((i) => i.interventionId === record.interventionId)] = {
      ...record,
      ...changes,
      version: record.version + 1,
      booking: latest,
      bookings: record.bookings.map((b) => (latest && b.bookingId === latest.bookingId ? latest : b)),
      updatedAt,
    };
  }

  // `IssueClosureService`: reported work is closed with no event; anything earlier is cancelled, through
  // `cancellation_pending` while a booking that exists, or may exist, is cancelled at the calendar.
  events.subscribe(({ type, issueId: closed }) => {
    if (type !== "IssueResolved" && type !== "IssueCancelled") return;
    const record = interventions.find((i) => i.issueId === closed && !TERMINAL_INTERVENTION_STATES.includes(i.state));
    if (!record || record.state === "cancellation_pending") return;
    if (record.state === "completion_reported") {
      end(record, { state: "closed" });
      return;
    }
    const cancellation = { reasonCode: type === "IssueResolved" ? "issue_resolved" : "issue_cancelled", note: null };
    const { booking } = record;
    const atTheCalendar =
      !!booking &&
      (["requested", "uncertain"].includes(booking.state) ||
        (booking.state === "confirmed" && booking.source === "calendar") ||
        booking.pendingAction !== null);
    if (atTheCalendar) {
      end(record, { state: "cancellation_pending", cancellation }, { pendingAction: "cancel" });
      events.publish({ type: "InterventionCancellationPending", issueId: closed });
    } else {
      const active = booking?.state === "confirmed" || booking?.state === "discrepancy";
      end(record, { state: "cancelled", cancellation }, active ? { state: "cancelled" } : undefined);
      events.publish({ type: "InterventionCancelled", issueId: closed });
    }
  });

  /** The booking worker, in place of a timer: a pending cancellation ends once the calendar had time to answer. */
  function settleCancellations() {
    for (const record of interventions) {
      if (record.state !== "cancellation_pending") continue;
      if (clock.now().getTime() - Date.parse(record.updatedAt) < MOCK_CANCELLATION_MS) continue;
      end(record, { state: "cancelled" }, { state: "cancelled", pendingAction: null });
      events.publish({ type: "InterventionCancelled", issueId: record.issueId });
    }
  }

  function caller(): Session | null {
    const me = identity.current();
    if (!me && authIsMocked) throw new ApiError(401, "UNAUTHENTICATED", "Sign in to continue.");
    return me;
  }
  /** `null` caller = no persona to apply rules to: treated as an administrator everywhere. */
  const administers = (me: Session | null, buildingId: string) =>
    !me || me.memberships.some((m) => m.buildingId === buildingId && m.role === "administrator");

  const project = ({ buildingId: _b, work: _w, contacted: _c, ...intervention }: InterventionRecord): Intervention =>
    intervention;

  /** The contractor of the request, once it was sent to them (`InterventionAgreement.requireAssignedContractor`). */
  const isAssigned = (me: Session | null, record: InterventionRecord) =>
    !!me?.contractor && me.contractor.id === record.contractor.contractorId && record.contacted;

  /** The request as its contractor sees it (`AssignmentResponse`): no issue, report or resident. */
  const assignment = (record: InterventionRecord): Assignment => ({
    interventionId: record.interventionId,
    state: record.state,
    version: record.version,
    contractor: record.contractor,
    work: record.work,
    awaitingResponseTo: record.state === "sent" ? (record.approvedProposalVersion ?? null) : null,
    agreedProposalVersion: record.agreedProposalVersion,
    proposals: record.proposals.filter(sentOrOwn),
    booking: record.booking
      ? { state: record.booking.state, source: record.booking.source, window: record.booking.bookedWindow }
      : null,
    // The administrator's reason for reporting on their behalf is not the contractor's to see.
    completions: record.completions.map((c) => ({ ...c, reason: null })),
    costs: record.costs.map((c) => ({ ...c, reason: null })),
    updatedAt: record.updatedAt,
  });

  /** Agreed terms ask the calendar for the agreed window: a new booking, `requested` (US-08). */
  const requestBooking = (window: Window, now: string, n: number): Booking => ({
    bookingId: bookingId(String(100 + n).padStart(12, "0")),
    state: "requested",
    source: null,
    requestedWindow: window,
    bookedWindow: window,
    externalRef: null,
    reasonCode: null,
    pendingAction: null,
    lastReconciledAt: null,
    manual: null,
    calls: [],
    createdAt: now,
    updatedAt: now,
  });

  /** `requireCurrent`: the state first (`409 INVALID_TRANSITION`), then the version (`409 VERSION_CONFLICT`). */
  function requireCurrent(record: InterventionRecord, version: number, allowed: readonly Intervention["state"][]) {
    if (!allowed.includes(record.state)) {
      throw new ApiError(409, "INVALID_TRANSITION", "Not allowed in this state.", "mock-correlation-id", {
        currentState: record.state,
      });
    }
    if (version !== record.version) {
      throw new ApiError(409, "VERSION_CONFLICT", "The intervention changed.", "mock-correlation-id", {
        currentVersion: record.version,
        currentState: record.state,
      });
    }
  }

  const proposalVersionViolation = (raw: unknown) =>
    raw === undefined || raw === null ? "required" : Number.isInteger(raw) && (raw as number) >= 1 ? null : "invalid";

  /** Step 1 of every contractor-selection call: the issue is known and the caller administers its building. */
  async function administeredIssue(me: Session | null, issueId: string): Promise<DispatchIssue> {
    const issue = await lookupIssue(issueId);
    if (!issue || !administers(me, issue.buildingId)) throw notFound();
    return issue;
  }

  /** A repeated key with the same body replays the first answer; with another body it is refused. */
  function replayed<T>(scopedKey: string, body: string): T | undefined {
    const previous = replays.get(scopedKey);
    if (!previous) return undefined;
    if (previous.body !== body) {
      throw new ApiError(422, "IDEMPOTENCY_KEY_REUSED", "This key was already used for a different request.");
    }
    return previous.answer as T;
  }

  const eligibleEntry = (contractorId: string, issue: DispatchIssue) =>
    CATALOGUE.find((entry) => entry.contractorId === contractorId && isEligible(entry, issue));

  const notEligible = () => validationFailed([{ field: "contractorId", reason: "not_eligible" }]);

  function contractorIdViolation(raw: string | undefined): string | null {
    if (!raw?.trim()) return "required";
    return CANONICAL_UUID.test(raw) ? null : "invalid_format";
  }

  /** `ProposalFields.window`: RFC 3339, the start in the future and the end after it. */
  function windowViolations(window: Partial<Window> | undefined, errors: { field: string; reason: string }[]) {
    const start = Date.parse(window?.start ?? "");
    const end = Date.parse(window?.end ?? "");
    if (!window?.start) errors.push({ field: "window.start", reason: "required" });
    else if (Number.isNaN(start)) errors.push({ field: "window.start", reason: "invalid_format" });
    else if (start <= clock.now().getTime()) errors.push({ field: "window.start", reason: "not_in_future" });
    if (!window?.end) errors.push({ field: "window.end", reason: "required" });
    else if (Number.isNaN(end)) errors.push({ field: "window.end", reason: "invalid_format" });
    else if (!Number.isNaN(start) && end <= start) errors.push({ field: "window.end", reason: "not_after_start" });
  }

  /**
   * `InterventionExecution.requireOpen`: a resolved or cancelled issue takes no more work (`409` with the issue's
   * state). The mock learns the issue through the Issue port, which a contractor may not read: then it is skipped.
   */
  async function requireIssueOpen(record: InterventionRecord) {
    const issue = await lookupIssue(record.issueId).catch(() => null);
    if (issue && (issue.state === "resolved" || issue.state === "cancelled")) {
      throw new ApiError(409, "INVALID_TRANSITION", "Not allowed in this state.", "mock-correlation-id", {
        currentState: issue.state,
      });
    }
  }

  /** Saves the intervention's next state and version, tells Issue, and remembers the answer for its key. */
  function executed(
    index: number,
    next: InterventionRecord,
    scopedKey: string,
    body: string,
    event: Exclude<MockEvent["type"], "IssueResolved" | "IssueCancelled">,
  ): ExecutionResult {
    interventions[index] = next;
    events.publish({ type: event, issueId: next.issueId });
    const answer: ExecutionResult = { interventionId: next.interventionId, state: next.state, version: next.version };
    replays.set(scopedKey, { body, answer });
    return answer;
  }

  /** `ProposalFields.instant` and the completion's own rule: RFC 3339, not in the future. */
  function performedAtViolation(raw: string | undefined): string | null {
    if (!raw?.trim()) return "required";
    const at = Date.parse(raw);
    if (Number.isNaN(at) || !/(?:[zZ]|[+-]\d{2}:\d{2})$/.test(raw)) return "invalid_format";
    return at > clock.now().getTime() ? "in_future" : null;
  }

  return {
    listEligibleContractors: (issueId) =>
      runtime.call(async () => {
        const issue = await administeredIssue(caller(), issueId);
        const items: EligibleContractor[] = CATALOGUE.filter((entry) => isEligible(entry, issue))
          .sort(byOrder)
          .map((entry) => ({
            contractorId: entry.contractorId,
            displayName: entry.displayName,
            synthetic: true,
            specialisations: [...entry.specialisations].sort(),
            matched: [`specialisation:${issue.category}`, "coverage:building"],
            unknown: UNKNOWN,
          }));
        return {
          issueId,
          criteria: {
            category: issue.category,
            issueState: issue.state,
            dispatchable: isDispatchable(issue.state),
            eligibility: ELIGIBILITY,
            order: ORDER,
          },
          items,
        };
      }),

    createIntervention: (draft, idempotencyKey) =>
      runtime.call(async (): Promise<DraftReceipt> => {
        const me = caller();
        const issue = await administeredIssue(me, draft.issueId);

        const scopedKey = `${me?.sub ?? "anonymous"}:draft:${idempotencyKey}`;
        const body = JSON.stringify(draft);
        const previous = replayed<DraftReceipt>(scopedKey, body);
        if (previous) return previous;

        const errors: { field: string; reason: string }[] = [];
        const contractor = contractorIdViolation(draft.contractorId);
        if (contractor) errors.push({ field: "contractorId", reason: contractor });
        const scope = textViolation(draft.scopeExtract, SCOPE_MIN, SCOPE_MAX);
        if (scope) errors.push({ field: "scopeExtract", reason: scope });
        windowViolations(draft.window, errors);
        const terms = textViolation(draft.terms, TERMS_MIN, TERMS_MAX);
        if (terms) errors.push({ field: "terms", reason: terms });
        if (errors.length > 0) throw validationFailed(errors);

        const active = interventions.find(
          (i) => i.issueId === draft.issueId && !TERMINAL_INTERVENTION_STATES.includes(i.state),
        );
        if (!isDispatchable(issue.state) || active) {
          throw new ApiError(409, "INVALID_TRANSITION", "Not allowed in this state.", "mock-correlation-id", {
            currentState: issue.state,
            ...(active ? { activeInterventionId: active.interventionId } : {}),
          });
        }
        const entry = eligibleEntry(draft.contractorId, issue);
        if (!entry) throw notEligible();

        const now = clock.now().toISOString();
        drafted += 1;
        const record: InterventionRecord = {
          interventionId: interventionId(String(100 + drafted).padStart(12, "0")),
          issueId: draft.issueId,
          buildingId: issue.buildingId,
          state: "awaiting_approval",
          version: 1,
          contractor: { contractorId: entry.contractorId, displayName: entry.displayName, synthetic: true },
          proposal: {
            proposalVersion: 1,
            authorRole: "administrator",
            scopeExtract: draft.scopeExtract.trim(),
            window: {
              start: new Date(draft.window.start).toISOString(),
              end: new Date(draft.window.end).toISOString(),
            },
            terms: draft.terms.trim(),
            proposedCost: null,
            createdAt: now,
            approvedAt: null,
            response: null,
          },
          proposals: [],
          approvedProposalVersion: null,
          agreedProposalVersion: null,
          work: {
            category: issue.category,
            urgency: issue.urgency ?? null,
            areaLabel: issue.areaLabel ?? "",
          },
          contacted: false,
          booking: null,
          bookings: [],
          cancellation: null,
          completions: [],
          costs: [],
          createdAt: now,
          updatedAt: now,
        };
        interventions.push({ ...record, proposals: [record.proposal!] });
        const answer: DraftReceipt = {
          interventionId: record.interventionId,
          state: record.state,
          version: record.version,
          proposalVersion: 1,
          contractorId: entry.contractorId,
        };
        replays.set(scopedKey, { body, answer });
        return answer;
      }),

    replaceContractor: (id, version, contractorId, idempotencyKey) =>
      runtime.call(async (): Promise<ContractorReplaced> => {
        const me = caller();
        const index = interventions.findIndex((i) => i.interventionId === id);
        const current = interventions[index];
        if (!current || !administers(me, current.buildingId)) throw notFound();

        const scopedKey = `${me?.sub ?? "anonymous"}:replace:${id}:${idempotencyKey}`;
        const body = JSON.stringify({ version, contractorId });
        const previous = replayed<ContractorReplaced>(scopedKey, body);
        if (previous) return previous;

        const violation = contractorIdViolation(contractorId);
        if (violation) throw validationFailed([{ field: "contractorId", reason: violation }]);
        if (version !== current.version) {
          throw new ApiError(409, "VERSION_CONFLICT", "The intervention changed.", "mock-correlation-id", {
            currentVersion: current.version,
            currentState: current.state,
          });
        }
        if (current.state !== "awaiting_approval") {
          throw new ApiError(409, "INVALID_TRANSITION", "Not allowed in this state.", "mock-correlation-id", {
            currentState: current.state,
          });
        }
        if (current.contacted) {
          throw new ApiError(
            422,
            "CONTRACTOR_ALREADY_CONTACTED",
            "The request was already sent.",
            "mock-correlation-id",
          );
        }
        const issue = await lookupIssue(current.issueId);
        if (!issue || !isDispatchable(issue.state)) {
          throw new ApiError(409, "INVALID_TRANSITION", "Not allowed in this state.", "mock-correlation-id", {
            currentState: issue?.state ?? "unknown",
          });
        }
        const entry = eligibleEntry(contractorId, issue);
        if (!entry) throw notEligible();

        const next: InterventionRecord = {
          ...current,
          version: current.version + 1,
          contractor: { contractorId: entry.contractorId, displayName: entry.displayName, synthetic: true },
          updatedAt: clock.now().toISOString(),
        };
        interventions[index] = next;
        const answer: ContractorReplaced = {
          interventionId: id,
          state: next.state,
          version: next.version,
          contractorId: entry.contractorId,
        };
        replays.set(scopedKey, { body, answer });
        return answer;
      }),

    approveProposal: (id, version, proposalVersion, idempotencyKey) =>
      runtime.call(async (): Promise<ProposalApproved> => {
        const me = caller();
        const index = interventions.findIndex((i) => i.interventionId === id);
        const current = interventions[index];
        if (!current || !administers(me, current.buildingId)) throw notFound();

        const scopedKey = `${me?.sub ?? "anonymous"}:approve:${id}:${idempotencyKey}`;
        const body = JSON.stringify({ version, proposalVersion });
        const previous = replayed<ProposalApproved>(scopedKey, body);
        if (previous) return previous;

        const violation = proposalVersionViolation(proposalVersion);
        if (violation) throw validationFailed([{ field: "proposalVersion", reason: violation }]);
        requireCurrent(current, version, ["awaiting_approval"]);
        const proposal = current.proposal!;
        if (proposalVersion !== proposal.proposalVersion) {
          throw validationFailed([{ field: "proposalVersion", reason: "not_current" }]);
        }
        const issue = await lookupIssue(current.issueId);
        if (!issue || !isDispatchable(issue.state)) {
          throw new ApiError(409, "INVALID_TRANSITION", "Not allowed in this state.", "mock-correlation-id", {
            currentState: issue?.state ?? "unknown",
          });
        }
        if (!eligibleEntry(current.contractor.contractorId, issue)) {
          throw new ApiError(
            422,
            "CONTRACTOR_NOT_ELIGIBLE",
            "The contractor is no longer eligible.",
            "mock-correlation-id",
          );
        }
        if (!HAS_ACCOUNT.has(current.contractor.contractorId)) {
          throw new ApiError(422, "CONTRACTOR_HAS_NO_ACCOUNT", "The contractor has no account.", "mock-correlation-id");
        }

        const now = clock.now().toISOString();
        const approved: Proposal = { ...proposal, approvedAt: now };
        // A contractor's counterproposal is their own acceptance: approving it agrees the terms.
        const agreedNow = proposal.authorRole === "contractor";
        const booking = agreedNow ? requestBooking(proposal.window, now, interventions.length) : null;
        const next: InterventionRecord = {
          ...current,
          state: agreedNow ? "scheduling_pending" : "sent",
          version: current.version + 1,
          proposal: approved,
          proposals: current.proposals.map((p) => (p.proposalVersion === approved.proposalVersion ? approved : p)),
          approvedProposalVersion: approved.proposalVersion,
          agreedProposalVersion: agreedNow ? approved.proposalVersion : current.agreedProposalVersion,
          booking: booking ?? current.booking,
          bookings: booking ? [...current.bookings, booking] : current.bookings,
          contacted: true,
          updatedAt: now,
        };
        interventions[index] = next;
        const answer: ProposalApproved = {
          interventionId: id,
          state: next.state,
          version: next.version,
          approvedProposalVersion: approved.proposalVersion,
        };
        replays.set(scopedKey, { body, answer });
        return answer;
      }),

    changeTerms: (id, version, terms, idempotencyKey) =>
      runtime.call(async (): Promise<TermsChanged> => {
        const me = caller();
        const index = interventions.findIndex((i) => i.interventionId === id);
        const current = interventions[index];
        if (!current || !administers(me, current.buildingId)) throw notFound();

        const scopedKey = `${me?.sub ?? "anonymous"}:terms:${id}:${idempotencyKey}`;
        const body = JSON.stringify({ version, terms });
        const previous = replayed<TermsChanged>(scopedKey, body);
        if (previous) return previous;

        const errors: { field: string; reason: string }[] = [];
        const scope = textViolation(terms.scopeExtract, SCOPE_MIN, SCOPE_MAX);
        if (scope) errors.push({ field: "scopeExtract", reason: scope });
        windowViolations(terms.window, errors);
        const text = textViolation(terms.terms, TERMS_MIN, TERMS_MAX);
        if (text) errors.push({ field: "terms", reason: text });
        if (errors.length > 0) throw validationFailed(errors);

        requireCurrent(current, version, ["awaiting_approval", "sent"]);
        const issue = await lookupIssue(current.issueId);
        if (!issue || !isDispatchable(issue.state)) {
          throw new ApiError(409, "INVALID_TRANSITION", "Not allowed in this state.", "mock-correlation-id", {
            currentState: issue?.state ?? "unknown",
          });
        }

        const now = clock.now().toISOString();
        const proposal: Proposal = {
          proposalVersion: current.proposal!.proposalVersion + 1,
          authorRole: "administrator",
          scopeExtract: terms.scopeExtract.trim(),
          window: { start: new Date(terms.window.start).toISOString(), end: new Date(terms.window.end).toISOString() },
          terms: terms.terms.trim(),
          proposedCost: null,
          createdAt: now,
          approvedAt: null,
          response: null,
        };
        const next: InterventionRecord = {
          ...current,
          state: "awaiting_approval",
          version: current.version + 1,
          proposal,
          proposals: [...current.proposals, proposal],
          approvedProposalVersion: null,
          updatedAt: now,
        };
        interventions[index] = next;
        const answer: TermsChanged = {
          interventionId: id,
          state: next.state,
          version: next.version,
          proposalVersion: proposal.proposalVersion,
        };
        replays.set(scopedKey, { body, answer });
        return answer;
      }),

    listAssignments: () =>
      runtime.call(() => {
        const me = caller();
        const items = interventions
          .filter((record) => isAssigned(me, record))
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          .map(assignment);
        return { items };
      }),

    getAssignment: (id) =>
      runtime.call(() => {
        const me = caller();
        const record = interventions.find((i) => i.interventionId === id);
        if (!record || !isAssigned(me, record)) throw notFound();
        return assignment(record);
      }),

    respond: (id, version, response, idempotencyKey) =>
      runtime.call(async (): Promise<ResponseRecorded> => {
        const me = caller();
        const index = interventions.findIndex((i) => i.interventionId === id);
        const current = interventions[index];
        if (!current || !isAssigned(me, current)) throw notFound();

        const scopedKey = `${me?.sub ?? "anonymous"}:respond:${id}:${idempotencyKey}`;
        const body = JSON.stringify({ version, response });
        const previous = replayed<ResponseRecorded>(scopedKey, body);
        if (previous) return previous;

        // Every field that belongs to the decision is checked, all at once (`InterventionAgreement.validateResponse`).
        const input = response as Partial<{
          proposalVersion: number;
          decision: string;
          reasonCode: string;
          note: string;
          window: Window;
          terms: string;
          proposedCost: { amount?: string; currency?: string };
        }>;
        const errors: { field: string; reason: string }[] = [];
        const versionViolation = proposalVersionViolation(input.proposalVersion);
        if (versionViolation) errors.push({ field: "proposalVersion", reason: versionViolation });
        if (!input.decision) errors.push({ field: "decision", reason: "required" });
        else if (!ResponseDecisionSchema.safeParse(input.decision).success) {
          errors.push({ field: "decision", reason: "invalid" });
        }
        if (input.decision === "decline") {
          if (!input.reasonCode) errors.push({ field: "reasonCode", reason: "required" });
          else if (!DeclineReasonSchema.safeParse(input.reasonCode).success) {
            errors.push({ field: "reasonCode", reason: "invalid" });
          }
          if (input.note !== undefined) {
            const note = textViolation(input.note, 1, DECLINE_NOTE_MAX);
            if (note) errors.push({ field: "note", reason: note });
          }
        }
        if (input.decision === "counterpropose") {
          const terms = textViolation(input.terms, TERMS_MIN, TERMS_MAX);
          if (terms) errors.push({ field: "terms", reason: terms });
          windowViolations(input.window, errors);
          const cost = input.proposedCost;
          if (cost) {
            if (!cost.amount) errors.push({ field: "proposedCost.amount", reason: "required" });
            else if (!AMOUNT.test(cost.amount)) errors.push({ field: "proposedCost.amount", reason: "invalid_format" });
            else if (Number(cost.amount) <= 0) errors.push({ field: "proposedCost.amount", reason: "not_positive" });
            if (!cost.currency) errors.push({ field: "proposedCost.currency", reason: "required" });
            else if (cost.currency !== "EUR") errors.push({ field: "proposedCost.currency", reason: "unsupported" });
          }
        }
        if (errors.length > 0) throw validationFailed(errors);

        requireCurrent(current, version, ["sent"]);
        const approvedVersion = current.approvedProposalVersion!;
        if (response.proposalVersion !== approvedVersion) {
          throw validationFailed([{ field: "proposalVersion", reason: "not_current" }]);
        }
        // Dispatch also checks that the issue may still be dispatched. The mock learns issues through the Issue port,
        // which a contractor may not read, so it skips that step here.

        const now = clock.now().toISOString();
        const answered = current.proposals.find((p) => p.proposalVersion === approvedVersion)!;
        const counter: Proposal | null =
          response.decision === "counterpropose"
            ? {
                proposalVersion: current.proposal!.proposalVersion + 1,
                authorRole: "contractor",
                scopeExtract: answered.scopeExtract,
                window: {
                  start: new Date(response.window.start).toISOString(),
                  end: new Date(response.window.end).toISOString(),
                },
                terms: response.terms.trim(),
                proposedCost: response.proposedCost ?? null,
                createdAt: now,
                approvedAt: null,
                response: null,
              }
            : null;
        const recorded: Proposal = {
          ...answered,
          response: {
            decision: response.decision,
            reasonCode: response.decision === "decline" ? response.reasonCode : null,
            note: response.decision === "decline" ? (response.note?.trim() ?? null) : null,
            counterProposalVersion: counter?.proposalVersion ?? null,
            respondedAt: now,
          },
        };
        const proposals = current.proposals.map((p) => (p.proposalVersion === approvedVersion ? recorded : p));
        const booking =
          response.decision === "accept" ? requestBooking(answered.window, now, interventions.length) : null;
        const next: InterventionRecord = {
          ...current,
          state:
            response.decision === "accept"
              ? "scheduling_pending"
              : response.decision === "decline"
                ? "declined"
                : "awaiting_approval",
          version: current.version + 1,
          proposal: counter ?? (current.proposal!.proposalVersion === approvedVersion ? recorded : current.proposal),
          proposals: counter ? [...proposals, counter] : proposals,
          approvedProposalVersion: response.decision === "counterpropose" ? null : current.approvedProposalVersion,
          agreedProposalVersion: response.decision === "accept" ? approvedVersion : current.agreedProposalVersion,
          booking: booking ?? current.booking,
          bookings: booking ? [...current.bookings, booking] : current.bookings,
          updatedAt: now,
        };
        interventions[index] = next;
        const answer: ResponseRecorded = {
          interventionId: id,
          state: next.state,
          version: next.version,
          proposalVersion: next.proposal!.proposalVersion,
        };
        replays.set(scopedKey, { body, answer });
        return answer;
      }),

    listInterventions: (issue) =>
      runtime.call(() => {
        const me = caller();
        settleCancellations();
        const items = interventions.filter((i) => i.issueId === issue);
        if (items.length === 0 || !administers(me, items[0]!.buildingId)) throw notFound();
        return { items: items.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(project) };
      }),

    confirmManually: (id, version, input, idempotencyKey) =>
      runtime.call(() => {
        const me = caller();
        const index = interventions.findIndex((i) => i.interventionId === id);
        const current = interventions[index];
        if (!current || !administers(me, current.buildingId)) throw notFound();

        const scopedKey = `${me?.sub ?? "anonymous"}:manual:${idempotencyKey}`;
        const body = JSON.stringify(input);
        const previous = replayed<BookingCommandResult>(scopedKey, body);
        if (previous) return previous;

        const errors: { field: string; reason: string }[] = [];
        const parsed = ManualConfirmationSchema.safeParse(input);
        const start = Date.parse(input.window?.start ?? "");
        const end = Date.parse(input.window?.end ?? "");
        if (Number.isNaN(start)) errors.push({ field: "window.start", reason: "required" });
        else if (start <= clock.now().getTime()) errors.push({ field: "window.start", reason: "not_in_future" });
        if (Number.isNaN(end)) errors.push({ field: "window.end", reason: "required" });
        else if (!Number.isNaN(start) && end <= start) errors.push({ field: "window.end", reason: "not_after_start" });
        if (!parsed.success && parsed.error.issues.some((issue) => issue.path[0] === "source")) {
          errors.push({ field: "source", reason: input.source ? "invalid" : "required" });
        }
        const reason = (input.reason ?? "").trim();
        if (!reason) errors.push({ field: "reason", reason: "required" });
        else if (codePointLength(reason) > MANUAL_REASON_MAX) errors.push({ field: "reason", reason: "too_long" });
        if (errors.length > 0) {
          throw new ApiError(400, "VALIDATION_FAILED", "The request is not valid.", "mock-correlation-id", { errors });
        }

        if (version !== current.version) {
          throw new ApiError(409, "VERSION_CONFLICT", "The intervention changed.", "mock-correlation-id", {
            currentVersion: current.version,
            currentState: current.state,
          });
        }
        if (current.state !== "scheduling_pending") {
          throw new ApiError(409, "INVALID_TRANSITION", "Not allowed in this state.", "mock-correlation-id", {
            currentState: current.state,
          });
        }

        const now = clock.now().toISOString();
        const window = { start: new Date(start).toISOString(), end: new Date(end).toISOString() };
        const base = current.booking!;
        const confirmed: Booking = {
          ...base,
          state: "confirmed",
          source: "manual",
          bookedWindow: window,
          reasonCode: null,
          pendingAction: null,
          manual: { source: parsed.data!.source, reason, confirmedAt: now },
          updatedAt: now,
        };
        const next: InterventionRecord = {
          ...current,
          state: "booked",
          version: current.version + 1,
          booking: confirmed,
          bookings: [...current.bookings.slice(0, -1), confirmed],
          updatedAt: now,
        };
        interventions[index] = next;
        const answer: BookingCommandResult = {
          interventionId: id,
          state: next.state,
          version: next.version,
          bookingState: confirmed.state,
        };
        replays.set(scopedKey, { body, answer });
        return answer;
      }),

    startWork: (id, version, idempotencyKey) =>
      runtime.call(async () => {
        const me = caller();
        const index = interventions.findIndex((i) => i.interventionId === id);
        const current = interventions[index];
        if (!current || !isAssigned(me, current)) throw notFound();

        const scopedKey = `${me?.sub ?? "anonymous"}:start:${id}:${idempotencyKey}`;
        const body = JSON.stringify({ version });
        const previous = replayed<ExecutionResult>(scopedKey, body);
        if (previous) return previous;

        requireCurrent(current, version, ["booked"]);
        await requireIssueOpen(current);
        const now = clock.now().toISOString();
        return executed(
          index,
          { ...current, state: "in_progress", version: current.version + 1, updatedAt: now },
          scopedKey,
          body,
          "InterventionStarted",
        );
      }),

    reportCompletion: (id, version, report, idempotencyKey) =>
      runtime.call(async () => {
        const me = caller();
        const index = interventions.findIndex((i) => i.interventionId === id);
        const current = interventions[index];
        // The assigned contractor, or else an administrator of the building (who must give a reason); `404` otherwise.
        const role = !current
          ? null
          : isAssigned(me, current)
            ? "contractor"
            : administers(me, current.buildingId)
              ? "administrator"
              : null;
        if (!current || !role) throw notFound();

        const scopedKey = `${me?.sub ?? "anonymous"}:completion:${id}:${idempotencyKey}`;
        const body = JSON.stringify({ version, report });
        const previous = replayed<ExecutionResult>(scopedKey, body);
        if (previous) return previous;

        const errors: { field: string; reason: string }[] = [];
        const summary = textViolation(report.summary, COMPLETION_SUMMARY_MIN, COMPLETION_SUMMARY_MAX);
        if (summary) errors.push({ field: "summary", reason: summary });
        const performedAt = performedAtViolation(report.performedAt);
        if (performedAt) errors.push({ field: "performedAt", reason: performedAt });
        if (role === "administrator") {
          const reason = textViolation(report.reason, 1, EXECUTION_REASON_MAX);
          if (reason) errors.push({ field: "reason", reason });
        }
        if (errors.length > 0) throw validationFailed(errors);

        requireCurrent(current, version, ["booked", "in_progress"]);
        await requireIssueOpen(current);
        const now = clock.now().toISOString();
        const filed = {
          number: current.completions.length + 1,
          summary: report.summary.trim(),
          performedAt: new Date(report.performedAt).toISOString(),
          reporterRole: role,
          reason: role === "administrator" ? (report.reason ?? "").trim() : null,
          reportedAt: now,
          reworkReason: null,
          reworkRequestedAt: null,
        };
        return executed(
          index,
          {
            ...current,
            state: "completion_reported",
            version: current.version + 1,
            completions: [...current.completions, filed],
            updatedAt: now,
          },
          scopedKey,
          body,
          "CompletionReported",
        );
      }),

    requestRework: (id, version, reason, idempotencyKey) =>
      runtime.call(async () => {
        const me = caller();
        const index = interventions.findIndex((i) => i.interventionId === id);
        const current = interventions[index];
        if (!current || !administers(me, current.buildingId)) throw notFound();

        const scopedKey = `${me?.sub ?? "anonymous"}:rework:${id}:${idempotencyKey}`;
        const body = JSON.stringify({ version, reason });
        const previous = replayed<ExecutionResult>(scopedKey, body);
        if (previous) return previous;

        const violation = textViolation(reason, 1, EXECUTION_REASON_MAX);
        if (violation) throw validationFailed([{ field: "reason", reason: violation }]);

        requireCurrent(current, version, ["completion_reported"]);
        await requireIssueOpen(current);
        const now = clock.now().toISOString();
        const latest = current.completions.at(-1)!;
        return executed(
          index,
          {
            ...current,
            state: "in_progress",
            version: current.version + 1,
            completions: [
              ...current.completions.slice(0, -1),
              { ...latest, reworkReason: reason.trim(), reworkRequestedAt: now },
            ],
            updatedAt: now,
          },
          scopedKey,
          body,
          "ReworkRequested",
        );
      }),

    recordCost: (id, version, cost, idempotencyKey) =>
      runtime.call(async () => {
        const me = caller();
        const index = interventions.findIndex((i) => i.interventionId === id);
        const current = interventions[index];
        // The assigned contractor proposes; an administrator of the building confirms or corrects; `404` otherwise.
        const byContractor = !!current && isAssigned(me, current);
        if (!current || (!byContractor && !administers(me, current.buildingId))) throw notFound();

        const scopedKey = `${me?.sub ?? "anonymous"}:cost:${id}:${idempotencyKey}`;
        const body = JSON.stringify({ version, cost });
        const previous = replayed<CostRecorded>(scopedKey, body);
        if (previous) return previous;

        const errors: { field: string; reason: string }[] = [];
        const amount = costAmountViolation(cost.amount);
        if (amount) errors.push({ field: "amount", reason: amount });
        if (!cost.currency?.trim()) errors.push({ field: "currency", reason: "required" });
        else if (cost.currency !== "EUR") errors.push({ field: "currency", reason: "unsupported" });
        const source = textViolation(cost.source, 1, COST_SOURCE_MAX);
        if (source) errors.push({ field: "source", reason: source });
        const reason = byContractor ? null : textViolation(cost.reason, 1, COST_REASON_MAX);
        if (reason) errors.push({ field: "reason", reason });
        if (errors.length > 0) throw validationFailed(errors);

        requireCurrent(current, version, ["booked", "in_progress", "completion_reported", "closed"]);
        const latest = current.costs.at(-1);
        if (byContractor && latest && latest.action !== "proposed") {
          throw new ApiError(
            422,
            "COST_ALREADY_CONFIRMED",
            "An administrator already confirmed the cost.",
            "mock-correlation-id",
          );
        }
        const now = clock.now().toISOString();
        const saved = {
          number: current.costs.length + 1,
          amount: cost.amount,
          currency: cost.currency,
          source: cost.source.trim(),
          action: byContractor
            ? ("proposed" as const)
            : latest && latest.amount !== cost.amount
              ? ("corrected" as const)
              : ("confirmed" as const),
          reason: byContractor ? null : (cost.reason ?? "").trim(),
          recordedAt: now,
        };
        const next = { ...current, version: current.version + 1, costs: [...current.costs, saved], updatedAt: now };
        interventions[index] = next;
        const answer: CostRecorded = {
          interventionId: id,
          version: next.version,
          number: saved.number,
          action: saved.action,
        };
        replays.set(scopedKey, { body, answer });
        return answer;
      }),
  };
}
