import type { MockIdentity } from "@/adapters/mock/auth-session";
import { BUILDINGS, seedIssues } from "@/adapters/mock/data";
import type { MockRuntime } from "@/adapters/mock/runtime";
import {
  type Booking,
  type BookingCommandResult,
  type ContractorReplaced,
  type DraftReceipt,
  type EligibleContractor,
  type Intervention,
  MANUAL_REASON_MAX,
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

/** An intervention as the mock Dispatch service stores it: with its building, which the answer does not carry. */
interface InterventionRecord extends Intervention {
  readonly buildingId: string;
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
      ? { buildingId: issue.buildingId, state: issue.state, category: issue.triage?.category ?? null }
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
  const record = (rest: Omit<InterventionRecord, "bookings" | "contractor" | "cancellation">): InterventionRecord => ({
    contractor: CONTRACTOR,
    cancellation: null,
    ...rest,
    bookings: rest.booking ? [rest.booking] : [],
  });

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
): DispatchApi {
  const interventions: InterventionRecord[] = seedInterventions(clock.now());
  const replays = new Map<string, { body: string; answer: unknown }>();
  let drafted = 0;

  function caller(): Session | null {
    const me = identity.current();
    if (!me && authIsMocked) throw new ApiError(401, "UNAUTHENTICATED", "Sign in to continue.");
    return me;
  }
  /** `null` caller = no persona to apply rules to: treated as an administrator everywhere. */
  const administers = (me: Session | null, buildingId: string) =>
    !me || me.memberships.some((m) => m.buildingId === buildingId && m.role === "administrator");

  const project = ({ buildingId: _b, ...intervention }: InterventionRecord): Intervention => intervention;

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
            scopeExtract: draft.scopeExtract.trim(),
            window: {
              start: new Date(draft.window.start).toISOString(),
              end: new Date(draft.window.end).toISOString(),
            },
            terms: draft.terms.trim(),
            createdAt: now,
          },
          agreedProposalVersion: null,
          booking: null,
          bookings: [],
          cancellation: null,
          createdAt: now,
          updatedAt: now,
        };
        interventions.push(record);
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

    listInterventions: (issue) =>
      runtime.call(() => {
        const me = caller();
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
  };
}
