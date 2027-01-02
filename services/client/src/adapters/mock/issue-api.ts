import type { MockIdentity } from "@/adapters/mock/auth-session";
import { AREAS, BUILDINGS, type MockIssueRecord, seedIssues } from "@/adapters/mock/data";
import { buildingKpis } from "@/adapters/mock/kpis";
import { createMockEvents, type MockEvent, type MockEvents } from "@/adapters/mock/events";
import type { MockRuntime } from "@/adapters/mock/runtime";
import {
  type Association,
  type AssociationRequest,
  type AssociationResult,
  type BuildingRole,
  type ClosureResult,
  closureReasonViolation,
  type DuplicateCandidate,
  type DuplicateReview,
  type HistoryEntry,
  type Issue,
  type IssueState,
  type PublicationResult,
  PublicationRequestSchema,
  ReopenReasonSchema,
  type Report,
  type ReportReceipt,
  type ReportSummary,
  ResolutionKindSchema,
  SubmitReportSchema,
  type TriageResult,
  TriageRequestSchema,
} from "@/contracts/issue";
import type { Session } from "@/ports/auth-session";
import type { Clock } from "@/ports/clock";
import type { IssueApi } from "@/ports/issue-api";
import { ApiError } from "@/shared/lib/errors";
import { randomId } from "@/shared/lib/id";

const PAGE_SIZE = 20;
/** Manual triage is allowed from these states (technical design §3.1). */
const TRIAGEABLE: readonly IssueState[] = ["received", "in_triage", "triaged"];

const isOpen = (state: IssueState) => state !== "resolved" && state !== "cancelled";

/** How Issue records each Dispatch event, and the state it gives an open issue (technical design §3.3). */
const DISPATCH_EVENTS: Readonly<
  Record<
    Exclude<MockEvent["type"], "IssueResolved" | "IssueCancelled">,
    { readonly entry: string; readonly actorRole: HistoryEntry["actorRole"]; readonly state?: IssueState }
  >
> = {
  InterventionStarted: { entry: "intervention_started", actorRole: "contractor", state: "in_progress" },
  CompletionReported: { entry: "completion_reported", actorRole: "contractor", state: "awaiting_validation" },
  ReworkRequested: { entry: "rework_requested", actorRole: "administrator", state: "in_progress" },
  InterventionCancellationPending: { entry: "intervention_cancellation_pending", actorRole: "system" },
  InterventionCancelled: { entry: "intervention_cancelled", actorRole: "system", state: "triaged" },
};

interface StoredReport extends Omit<Report, "issue"> {
  readonly authorId: string;
}

type IssueRecord = { -readonly [K in keyof MockIssueRecord]: MockIssueRecord[K] };

const notFound = () => new ApiError(404, "NOT_FOUND", "Not found.", "mock-correlation-id");

const validationError = (issues: readonly { path: readonly PropertyKey[]; message: string }[]) =>
  new ApiError(400, "VALIDATION_FAILED", "The request is not valid.", "mock-correlation-id", {
    errors: issues.map((issue) => ({ field: String(issue.path[0]), reason: issue.message })),
  });

/**
 * In-memory Issue service. Applies the same rules as the real one (services/issue README, technical design §3.1), so
 * each persona sees and may do what it would against the service: membership filtering, `404` for anything outside the
 * caller's scope, role projections (residents never see internal history or reasons), text validation, the area check,
 * idempotent replay, and `If-Match` version checks with `409` on a stale or impossible change.
 */
export function mockIssueApi(
  identity: MockIdentity,
  runtime: MockRuntime,
  clock: Clock,
  /** Auth is mocked too: no persona means no session, as a real service would answer 401. */
  authIsMocked: boolean,
  /** Dispatch's events in, and the closures Dispatch acts on out. */
  events: MockEvents = createMockEvents(),
): IssueApi {
  const issues: IssueRecord[] = seedIssues(clock.now()).map((issue) => ({ ...issue }));
  const reports: StoredReport[] = [];
  const replays = new Map<string, { body: string; answer: unknown }>();
  /** Issues whose intervention Dispatch is still cancelling: they cannot be reopened yet. */
  const ending = new Set<string>();
  /** What is decided about two issues now, by both IDs in order: one pair, whichever issue it was decided from. */
  const pairs = new Map<string, { status: Association["status"]; reason: string; decidedAt: string }>();
  const pairKey = (one: string, other: string) => [one, other].sort().join(":");

  const record = (issue: IssueRecord, entry: Omit<HistoryEntry, "sequence" | "occurredAt">) => {
    issue.history = [
      ...issue.history,
      { sequence: issue.history.length + 1, occurredAt: clock.now().toISOString(), ...entry },
    ];
  };

  // A resolved or cancelled issue never moves: the event is shown in its history only.
  events.subscribe((event) => {
    if (event.type === "IssueResolved" || event.type === "IssueCancelled") return;
    const issue = issues.find((i) => i.issueId === event.issueId);
    if (!issue) return;
    if (event.type === "InterventionCancellationPending") ending.add(issue.issueId);
    if (event.type === "InterventionCancelled") ending.delete(issue.issueId);
    const { entry, actorRole, state } = DISPATCH_EVENTS[event.type];
    const applied = isOpen(issue.state);
    if (applied && state && state !== issue.state) {
      issue.state = state;
      issue.version += 1;
    }
    record(issue, { type: entry, visibility: "public", actorRole, applied });
  });

  /** The signed-in persona; `null` when sign-in is real and this port is mocked (no persona to apply rules to). */
  function caller(): Session | null {
    const me = identity.current();
    if (!me && authIsMocked) throw new ApiError(401, "UNAUTHENTICATED", "Sign in to continue.");
    return me;
  }

  /** `null` caller = no persona to apply rules to: treated as an administrator everywhere. */
  const roleIn = (me: Session | null, buildingId: string) =>
    me ? me.memberships.find((m) => m.buildingId === buildingId)?.role : "administrator";
  /** A person may hold both roles in one building (the service checks each role on its own). */
  const hasRole = (me: Session, buildingId: string, role: BuildingRole) =>
    me.memberships.some((m) => m.buildingId === buildingId && m.role === role);
  const administers = (me: Session | null, buildingId: string) => !me || hasRole(me, buildingId, "administrator");

  const mayReadReport = (me: Session | null, report: StoredReport) =>
    !me || report.authorId === me.sub || administers(me, report.buildingId);
  /** Administrators, the issue's reporters and, once a summary is published, every member of the building (US-04). */
  const mayReadIssue = (me: Session | null, issue: IssueRecord) =>
    administers(me, issue.buildingId) ||
    (!!me && issue.reporterIds.includes(me.sub)) ||
    (!!issue.summary && !!roleIn(me, issue.buildingId));

  /**
   * What a role may see of an issue: residents get no suggestion, no critical alert and no reason. Everyone gets the
   * impact as a count (never who) and their own subscription.
   */
  function project(
    me: Session | null,
    {
      reporterIds: _r,
      history: _h,
      reportTexts: _t,
      similar: _s,
      impactUserIds = [],
      subscriberIds = [],
      ...issue
    }: IssueRecord,
  ): Issue {
    const own = {
      impact: issue.summary ? { count: impactUserIds.length, mine: !!me && impactUserIds.includes(me.sub) } : null,
      subscribed: !!me && subscriberIds.includes(me.sub),
    };
    if (administers(me, issue.buildingId)) return { ...issue, ...own };
    return {
      ...issue,
      ...own,
      suggestion: null,
      criticalCheck: null,
      triage: issue.triage && { ...issue.triage, reason: null },
    };
  }

  const findIssue = (me: Session | null, issueId: string) => {
    const issue = issues.find((i) => i.issueId === issueId);
    if (!issue || !mayReadIssue(me, issue)) throw notFound();
    return issue;
  };

  const issueStatus = (issueId: string) => {
    const issue = issues.find((i) => i.issueId === issueId)!;
    return { state: issue.state, version: issue.version };
  };

  /** Same key and body replay the first answer; the same key with another body is refused (24-hour replay). */
  function idempotent<T>(me: Session | null, operation: string, key: string, body: unknown, run: () => T): T {
    const scopedKey = `${me?.sub ?? "anonymous"}:${operation}:${key}`;
    const serialized = JSON.stringify(body);
    const previous = replays.get(scopedKey);
    if (previous) {
      if (previous.body !== serialized) {
        throw new ApiError(422, "IDEMPOTENCY_KEY_REUSED", "This key was already used for a different request.");
      }
      return previous.answer as T;
    }
    const answer = run();
    replays.set(scopedKey, { body: serialized, answer });
    return answer;
  }

  /**
   * `IssueClosing`: who may act (404, then 403), every field at once (400), then the version and the state (409). A
   * refused decision changes nothing; a repeated key replays the first answer.
   */
  function decideClosure(
    action: "closure" | "cancellation" | "reopening",
    issueId: string,
    version: number,
    key: string,
    input: { kind?: string; reasonCode?: string; reason?: string },
    reasonRequired: boolean,
  ): ClosureResult {
    const me = caller();
    const issue = findIssue(me, issueId);
    if (!administers(me, issue.buildingId)) {
      throw new ApiError(403, "FORBIDDEN", "Only the building's administrators may do this.", "mock-correlation-id");
    }
    const kind = ResolutionKindSchema.safeParse(input.kind).data ?? null;
    const reasonCode = ReopenReasonSchema.safeParse(input.reasonCode).data ?? null;
    const violations: { path: string[]; message: string }[] = [];
    if (action === "closure" && !kind)
      violations.push({ path: ["kind"], message: input.kind ? "invalid" : "required" });
    if (action === "reopening" && !reasonCode) {
      violations.push({ path: ["reasonCode"], message: input.reasonCode ? "invalid" : "required" });
    }
    const reasonProblem = closureReasonViolation(input.reason, reasonRequired);
    if (reasonProblem) violations.push({ path: ["reason"], message: reasonProblem });
    if (violations.length > 0) throw validationError(violations);

    return idempotent(me, `${action}:${issueId}`, key, { version, ...input }, (): ClosureResult => {
      const conflict = { currentVersion: issue.version, currentState: issue.state };
      if (version !== issue.version) {
        throw new ApiError(
          409,
          "VERSION_CONFLICT",
          "The issue changed since you loaded it.",
          "mock-correlation-id",
          conflict,
        );
      }
      const allowed =
        action === "reopening"
          ? issue.state === "resolved"
          : kind === "validated"
            ? issue.state === "awaiting_validation"
            : isOpen(issue.state);
      if (!allowed) {
        throw new ApiError(409, "INVALID_TRANSITION", "Not allowed in this state.", "mock-correlation-id", {
          currentState: issue.state,
        });
      }
      if (action === "reopening" && ending.has(issueId)) {
        throw new ApiError(
          409,
          "INTERVENTION_ENDING",
          "An earlier intervention has not ended yet.",
          "mock-correlation-id",
        );
      }
      issue.state = action === "closure" ? "resolved" : action === "cancellation" ? "cancelled" : "in_triage";
      issue.version += 1;
      record(issue, {
        type:
          action === "closure" ? "issue_resolved" : action === "cancellation" ? "issue_cancelled" : "issue_reopened",
        visibility: "public",
        actorRole: "administrator",
        reason: input.reason?.trim() || null,
        code: kind ?? reasonCode,
      });
      const result = { issueId, state: issue.state, version: issue.version, kind, reasonCode };
      if (action !== "reopening") {
        events.publish({ type: action === "closure" ? "IssueResolved" : "IssueCancelled", issueId });
      }
      return result;
    });
  }

  const reportTexts = (issue: IssueRecord) => [
    ...(issue.reportTexts ?? []),
    ...reports.filter((report) => report.issueId === issue.issueId).map((report) => report.text),
  ];

  function administered(me: Session | null, issueId: string): IssueRecord {
    const issue = findIssue(me, issueId);
    if (!administers(me, issue.buildingId)) {
      throw new ApiError(403, "FORBIDDEN", "Only the building's administrators may do this.", "mock-correlation-id");
    }
    return issue;
  }

  function reviewDuplicates(issueId: string): DuplicateReview {
    const issue = administered(caller(), issueId);
    const others = issues.filter((other) => other.buildingId === issue.buildingId && other !== issue);
    const summary = ({ issueId, version, state, areaLabel, createdAt }: IssueRecord) => ({
      issueId,
      version,
      state,
      areaLabel,
      createdAt,
    });
    return {
      issueId,
      version: issue.version,
      source: "rules",
      rulesVersion: "duplicate-candidates-v1",
      windowDays: 14,
      reports: reportTexts(issue),
      candidates: others.flatMap((other): DuplicateCandidate[] => {
        const match = issue.similar?.find((similar) => similar.issueId === other.issueId);
        if (!match || !isOpen(issue.state) || !isOpen(other.state) || pairs.has(pairKey(issueId, other.issueId))) {
          return [];
        }
        const apart = Math.abs(Date.parse(issue.createdAt) - Date.parse(other.createdAt));
        return [
          {
            ...summary(other),
            hoursApart: Math.floor(apart / 3_600_000),
            sharedWords: [...match.sharedWords],
            sameCategory: !!issue.triage && issue.triage.category === other.triage?.category,
            reports: reportTexts(other),
          },
        ];
      }),
      associations: others.flatMap((other): Association[] => {
        const pair = pairs.get(pairKey(issueId, other.issueId));
        return pair ? [{ ...summary(other), ...pair }] : [];
      }),
    };
  }

  /** `IssueLinking`: who may act, every field, the other issue (404), both versions, then what is already decided. */
  function decideAssociation(
    issueId: string,
    version: number,
    input: AssociationRequest,
    key: string,
  ): AssociationResult {
    const me = caller();
    const issue = administered(me, issueId);
    const reasonProblem = closureReasonViolation(input.reason, true);
    if (reasonProblem) throw validationError([{ path: ["reason"], message: reasonProblem }]);
    return idempotent(me, "associations", key, { issueId, version, ...input }, (): AssociationResult => {
      const other = issues.find((i) => i.issueId === input.otherIssueId && i.buildingId === issue.buildingId);
      if (!other) throw notFound();
      const stale = version !== issue.version ? issue : input.otherVersion !== other.version ? other : null;
      if (stale) {
        throw new ApiError(409, "VERSION_CONFLICT", "The issue changed since you loaded it.", "mock-correlation-id", {
          currentVersion: stale.version,
          currentState: stale.state,
        });
      }
      const pair = pairKey(issueId, other.issueId);
      const current = pairs.get(pair)?.status ?? null;
      if ((input.action === "undo") === (current === null)) {
        throw new ApiError(
          409,
          "ASSOCIATION_CONFLICT",
          "It does not fit what is already decided.",
          "mock-correlation-id",
          { currentStatus: current },
        );
      }
      const status = input.action === "undo" ? null : input.action === "confirm" ? "linked" : "rejected";
      const reason = input.reason.trim();
      if (status) pairs.set(pair, { status, reason, decidedAt: clock.now().toISOString() });
      else pairs.delete(pair);
      for (const [changed, related] of [
        [issue, other],
        [other, issue],
      ] as const) {
        changed.version += 1;
        record(changed, {
          type: status ? `duplicate_${status}` : "duplicate_undone",
          visibility: "internal",
          actorRole: "administrator",
          reason,
          relatedIssueId: related.issueId,
        });
      }
      return { issueId, version: issue.version, otherIssueId: other.issueId, otherVersion: other.version, status };
    });
  }

  return {
    list: ({ buildingId, page = 0 }) =>
      runtime.call(() => {
        const me = caller();
        const visible = issues
          .filter((issue) => mayReadIssue(me, issue) && (!buildingId || issue.buildingId === buildingId))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        const items = visible.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((record): Issue => {
          const issue = project(me, record);
          // Lists never carry the reason or the suggestion's explanation, not even to administrators: both are written
          // from private text and read on the issue itself (#108).
          return {
            ...issue,
            triage: issue.triage && { ...issue.triage, reason: null },
            suggestion: issue.suggestion && { ...issue.suggestion, rationale: null },
          };
        });
        return { items, page, size: PAGE_SIZE, hasMore: visible.length > (page + 1) * PAGE_SIZE };
      }),

    listAreas: (buildingId) =>
      runtime.call(() => {
        const me = caller();
        const areas = AREAS[buildingId];
        if (!areas || !roleIn(me, buildingId)) throw notFound();
        return [...areas];
      }),

    getBuildingKpis: (buildingId) =>
      runtime.call(() => {
        const areas = AREAS[buildingId];
        // Administrators only: the figures count issues a resident may not see.
        if (!areas || !administers(caller(), buildingId)) throw notFound();
        return buildingKpis(
          buildingId,
          areas,
          issues.map((record) => ({
            ...project(null, record),
            resolvedAt: record.history.findLast((entry) => entry.type === "issue_resolved")?.occurredAt ?? null,
          })),
          clock.now(),
        );
      }),

    submitReport: (input, idempotencyKey) =>
      runtime.call(() => {
        const me = caller();
        // In the service's order: identifiers first, then membership (404, whatever the text), then the text.
        const parsed = SubmitReportSchema.safeParse(input);
        const invalid = (fields: readonly string[]) => {
          const issues = (parsed.error?.issues ?? []).filter((issue) => fields.includes(String(issue.path[0])));
          if (issues.length > 0) throw validationError(issues);
        };
        invalid(["buildingId", "areaId"]);
        const role = roleIn(me, input.buildingId);
        if (!role) throw notFound();
        invalid(["text"]);
        const report = parsed.data!;
        const area = AREAS[report.buildingId]?.find((a) => a.areaId === report.areaId);
        if (!area) {
          throw new ApiError(400, "INVALID_AREA", "The area does not exist in the selected building.", undefined, {
            errors: [{ field: "areaId", reason: "not_in_building" }],
          });
        }

        return idempotent(me, "report", idempotencyKey, report, (): ReportReceipt => {
          const submittedAt = clock.now().toISOString();
          const authorId = me?.sub ?? "anonymous";
          const building = Object.values(BUILDINGS).find((b) => b.buildingId === report.buildingId)!;
          const issue: IssueRecord = {
            issueId: randomId(),
            ...building,
            areaLabel: area.label,
            state: "received",
            version: 1,
            createdAt: submittedAt,
            triage: null,
            suggestion: null,
            reporterIds: [authorId],
            history: [
              {
                sequence: 1,
                type: "report_received",
                visibility: "public",
                actorRole: role === "administrator" ? "administrator" : "resident",
                occurredAt: submittedAt,
              },
            ],
          };
          issues.push(issue);
          const stored: StoredReport = {
            reportId: randomId(),
            issueId: issue.issueId,
            buildingId: report.buildingId,
            areaId: area.areaId,
            areaLabel: area.label,
            text: report.text,
            source: role === "administrator" ? "administrator_on_behalf" : "resident",
            authoredByMe: true,
            submittedAt,
            authorId,
          };
          reports.push(stored);
          return { reportId: stored.reportId, issueId: issue.issueId, state: "received", version: 1, submittedAt };
        });
      }),

    getReport: (reportId) =>
      runtime.call(() => {
        const me = caller();
        const report = reports.find((r) => r.reportId === reportId);
        if (!report || !mayReadReport(me, report)) throw notFound();
        const { authorId, ...visible } = report;
        return { ...visible, authoredByMe: !!me && authorId === me.sub, issue: issueStatus(report.issueId) };
      }),

    listReports: ({ buildingId, page = 0 }) =>
      runtime.call(() => {
        const me = caller();
        const visible = reports
          .filter((r) => mayReadReport(me, r) && (!buildingId || r.buildingId === buildingId))
          .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
        const items = visible
          .slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
          .map(({ text: _text, authorId, ...r }): ReportSummary => ({
            ...r,
            authoredByMe: !!me && authorId === me.sub,
            issue: issueStatus(r.issueId),
          }));
        return { items, page, size: PAGE_SIZE, hasMore: visible.length > (page + 1) * PAGE_SIZE };
      }),

    getIssue: (issueId) =>
      runtime.call(() => {
        const me = caller();
        return project(me, findIssue(me, issueId));
      }),

    getHistory: (issueId) =>
      runtime.call(() => {
        const me = caller();
        const issue = findIssue(me, issueId);
        const items: HistoryEntry[] = administers(me, issue.buildingId)
          ? [...issue.history]
          : issue.history.filter((e) => e.visibility === "public").map((e) => ({ ...e, reason: null, code: null }));
        return { items };
      }),

    triage: (issueId, version, decision, idempotencyKey) =>
      runtime.call(() => {
        const me = caller();
        const issue = findIssue(me, issueId);
        // Residents who may follow the issue still may not decide on it. They can see it, so the answer is 403, not 404.
        if (!administers(me, issue.buildingId)) {
          throw new ApiError(403, "FORBIDDEN", "Only the building's administrators may triage.", "mock-correlation-id");
        }
        const parsed = TriageRequestSchema.safeParse(decision);
        if (!parsed.success) throw validationError(parsed.error.issues);

        return idempotent(me, `triage:${issueId}`, idempotencyKey, { version, ...parsed.data }, (): TriageResult => {
          const conflict = { currentVersion: issue.version, currentState: issue.state };
          if (version !== issue.version) {
            throw new ApiError(
              409,
              "VERSION_CONFLICT",
              "The issue changed since you loaded it.",
              "mock-correlation-id",
              conflict,
            );
          }
          if (!TRIAGEABLE.includes(issue.state)) {
            throw new ApiError(
              409,
              "INVALID_TRANSITION",
              "This issue can no longer be triaged.",
              "mock-correlation-id",
              conflict,
            );
          }
          const { category, urgency, reason } = parsed.data;
          const decidedAt = clock.now().toISOString();
          issue.triage = { category, urgency, reason, decidedAt, decisionSource: "human" };
          // Once decided, the issue carries no suggestion; it stays in the history only (#108).
          issue.suggestion = null;
          issue.state = "triaged";
          issue.version += 1;
          issue.history = [
            ...issue.history,
            {
              sequence: issue.history.length + 1,
              type: "triage_decided",
              visibility: "public",
              actorRole: "administrator",
              occurredAt: decidedAt,
              category,
              urgency,
              reason,
            },
          ];
          return { issueId, state: issue.state, version: issue.version, category, urgency, decisionSource: "human" };
        });
      }),

    publish: (issueId, version, publication, idempotencyKey) =>
      runtime.call(() => {
        const me = caller();
        const issue = findIssue(me, issueId);
        if (!administers(me, issue.buildingId)) {
          throw new ApiError(
            403,
            "FORBIDDEN",
            "Only the building's administrators may publish.",
            "mock-correlation-id",
          );
        }
        const parsed = PublicationRequestSchema.safeParse(publication);
        if (!parsed.success) throw validationError(parsed.error.issues);
        const body = { version, ...parsed.data };
        return idempotent(me, `publish:${issueId}`, idempotencyKey, body, (): PublicationResult => {
          if (version !== issue.version) {
            throw new ApiError(
              409,
              "VERSION_CONFLICT",
              "The issue changed since you loaded it.",
              "mock-correlation-id",
              {
                currentVersion: issue.version,
                currentState: issue.state,
              },
            );
          }
          const publishedAt = clock.now().toISOString();
          issue.summary = { text: parsed.data.summary, publishedAt };
          issue.version += 1;
          issue.history = [
            ...issue.history,
            {
              sequence: issue.history.length + 1,
              type: "summary_published",
              visibility: "public",
              actorRole: "administrator",
              occurredAt: publishedAt,
            },
          ];
          return { issueId, version: issue.version, summary: issue.summary };
        });
      }),

    closeIssue: (issueId, version, closure, key) =>
      runtime.call(() => decideClosure("closure", issueId, version, key, { ...closure }, closure.kind !== "validated")),

    cancelIssue: (issueId, version, reason, key) =>
      runtime.call(() => decideClosure("cancellation", issueId, version, key, { reason }, true)),

    reopenIssue: (issueId, version, reopening, key) =>
      runtime.call(() => decideClosure("reopening", issueId, version, key, { ...reopening }, true)),

    getDuplicates: (issueId) => runtime.call(() => reviewDuplicates(issueId)),

    associate: (issueId, version, association, key) =>
      runtime.call(() => decideAssociation(issueId, version, association, key)),

    setImpact: (issueId, affected) =>
      runtime.call(() => {
        const me = caller();
        const issue = findIssue(me, issueId);
        // Residents of the building confirm impact on a published issue; nobody else, and never for someone else.
        if (!me || !hasRole(me, issue.buildingId, "resident")) {
          throw new ApiError(403, "FORBIDDEN", "Only the building's residents confirm impact.", "mock-correlation-id");
        }
        if (!issue.summary) {
          throw new ApiError(
            409,
            "NOT_PUBLISHED",
            "This issue is not shared with the building.",
            "mock-correlation-id",
          );
        }
        const others = (issue.impactUserIds ?? []).filter((userId) => userId !== me.sub);
        issue.impactUserIds = affected ? [...others, me.sub] : others;
        return { count: issue.impactUserIds.length, mine: affected };
      }),

    setSubscription: (issueId, subscribed) =>
      runtime.call(() => {
        const me = caller();
        const issue = findIssue(me, issueId);
        if (!me) throw new ApiError(403, "FORBIDDEN", "Sign in to subscribe.", "mock-correlation-id");
        const others = (issue.subscriberIds ?? []).filter((userId) => userId !== me.sub);
        issue.subscriberIds = subscribed ? [...others, me.sub] : others;
        return { subscribed };
      }),
  };
}
