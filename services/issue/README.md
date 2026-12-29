# Issue service

Bounded context **Issue** of BMC ([technical design §2.1](../../documents/07-technical-design.md#21-issue-service)): buildings, areas, memberships, reports, issues and their history. Spring Boot 4.1 on Java 25, MySQL 8.4 with Flyway ([ADR-002](../../documents/adr/ADR-002-technology-stack.md)).

Implemented so far:

- US-01-01 ([#85](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/85)): report submission and queries, with building permissions and 24-hour idempotency.
- US-02-01 ([#87](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/87)): manual triage with `If-Match`, the triage rows of the state table, issue queries and history projected by role.
- EN-02-04 ([#80](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/80)): tokens from the Keycloak realm `bmc`; `GET /me` passes on the account's email and platform roles; the seeded memberships are announced through the outbox.
- US-04-01 ([#89](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/89)): the shared summary an administrator publishes, who sees a shared issue, impact confirmations and subscriptions.
- US-03-03 ([#108](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/108)): a triage suggestion is applied when it answers the triage request and the issue is still `received`, recorded once per event, and shown to administrators as unconfirmed.
- US-14-02 ([#96](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/96)): Issue's own critical check (`critical-alerts-v1`). It runs with the report, without the AI, the broker or any network; its alerts are shown to the building's administrators and nothing removes one.
- US-07-03 ([#109](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/109)): Dispatch's intervention, booking and completion events move the issue by version, with one history entry per event; repeated, late and misplaced events have no effect.
- EN-02-02 ([#78](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/78)): the outbox is published to RabbitMQ, and `issue.inbox` delivers the AI's suggestions and Dispatch's events to the use cases above (see Messaging).
- US-09-02 ([#106](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/106)): an administrator resolves an issue (validated after the completion report, or manual with a justification), cancels it, or reopens a resolved one into triage. Issue records the decision and tells Dispatch through `IssueResolved`, `IssueCancelled` and `IssueStateChanged`; it never calls Dispatch.
- US-05 ([#57](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/57)): issues that may be the same fault, suggested by rules (`duplicate-candidates-v1`) to the building's administrators, who link them, mark them as different, or undo that. The rules **miss the 80% target** for precision and recall (see Possible duplicates).
- US-10-03 ([#110](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/110)): Issue chooses who is told about a report, a triage decision, a shared summary, Dispatch's contractor response, booking and completion events, and a closure or reopening (US-09-02, [#106](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/106)), and writes `NotificationRequested` for the Notification service in the same transaction. The publisher of EN-02-02 sends them to `notification.inbox`.

## Architecture

The layers are hexagonal, also called onion or clean architecture ([ADR-009](../../documents/adr/ADR-009-service-internal-architecture.md)). Dependencies point inwards only. `ArchitectureTest` (ArchUnit) enforces this and fails `mvn verify` on a wrong dependency.

```text
pt.isep.bmc.issue
├── domain/            pure Java: no Spring, JPA, Jackson or servlet types
│   ├── building/      BuildingId, Area, AreaKind
│   ├── membership/    Membership, UserId (Keycloak sub), BuildingAccess (access matrix rules), PlatformRole
│   ├── report/        Report, ReportText (10–4,000 code points), ReportIntake (domain service)
│   ├── issue/         Issue, IssueState, IssueTriage and SuggestionIntake (domain services), TriageDecision, TriageSuggestion, IssueHistoryEntry
│   ├── event/         DomainEvent: ReportSubmitted, TriageRequested, IssueTriaged, IssueStateChanged, MembershipGranted, MembershipRevoked
│   └── shared/        DomainException (sealed): validation, invalid area, access denied, forbidden, version conflict, invalid transition
├── application/       use cases and ports; depends only on domain
│   ├── port/in/       SubmitReportUseCase, DecideTriageUseCase, GetReportQuery, GetIssueQuery, GetProfileQuery, ...
│   ├── port/out/      repositories, EventOutbox, IdempotencyStore, TransactionRunner, IdGenerator, read models
│   ├── command/       SubmitReportService, DecideTriageService, RecordTriageSuggestionService, MembershipAnnouncementService, ...
│   ├── query/         ReportQueryService, IssueQueryService, ProfileQueryService, BuildingAreasQueryService
│   ├── idempotency/   IdempotencyKey, IdempotentExecutor (one effect per key)
│   └── error/         NotFoundException, IdempotencyKeyReusedException, StorageUnavailableException
├── adapters/in/       driving: REST controllers + DTOs, problem+json mapping, correlation ID, scheduled purge, start-up announcer
├── adapters/out/      driven: JPA (aggregates), JDBC (idempotency keys, read models), outbox, UUIDv7
└── config/            composition root: @Configuration wiring, security, Flyway seed, scheduling
```

- **Dependency injection.** Use cases are plain classes. Only `config/UseCaseConfig` creates them, by constructor injection, from their ports. Adapters implement the ports.
- **Transactions** are a port (`TransactionRunner`), not an annotation, so the application layer stays framework-free.
- **CQRS** exists only as packages. Commands go through the domain and the outbox. Queries read SQL projections of the same tables.
- **Adapters never depend on each other.** JPA entities are adapter classes, never the domain objects.

## API

Paths are service-relative. The edge serves them under `/api/issue` and strips that prefix. Every endpoint needs a bearer access token.

| Operation | Who | Result |
|---|---|---|
| `POST /reports` + `Idempotency-Key` | Resident of the building, or its administrator (source `administrator_on_behalf`) | `201`, `ETag: "1"`, `{reportId, issueId, state: "received", version: 1, submittedAt}` |
| `GET /reports/{id}` | The author, or an administrator of the building | Text, area, source, `authoredByMe` and the issue's `{state, version}`. Never the author's identity |
| `GET /reports?buildingId=&page=&size=` | Any user | Own reports, plus every report of the buildings the caller administers, newest first. No text |
| `GET /me` | Any user | `{userId, displayName, email, platformRoles, memberships}`. Memberships (with building names) come only from this service's data. `email` and `platformRoles` (for example `["platform_staff"]`) are passed on from the access token for display and grant nothing here; `displayName` is the stored profile name, else the token's `name` |
| `GET /issues?buildingId=&page=&size=` | Any user | Issues of the buildings the caller administers, the issues the caller reported, and the issues with a published summary in the buildings the caller belongs to, newest first. Each item: `{issueId, buildingId, buildingName, areaLabel, state, version, createdAt, triage, suggestion, summary, impact, subscribed, criticalCheck}`. No report text, no triage reason |
| `GET /issues/{id}` | Administrators of the building; whoever reported it; once a summary is published, every member of the building | The same item, `ETag` with the version. `triage` is `null` until decided, else `{category, urgency, reason, decidedAt, decisionSource: "human"}`; `reason` is `null` for residents. `suggestion` is for administrators of the building only: `null` for everyone else, while no suggestion was applied, and once a person decided; else `{category, urgency, origin, rationale, needsReview, failureCode, suggestedAt, rulesVersion, modelVersion}`, with `rationale` `null` in the list. `summary` is `null` until published, else `{text, publishedAt}`. `impact` is `null` until published, else `{count, mine}`. `subscribed` is the caller's own choice. `criticalCheck` is `{status, rulesVersion, signals: [{code, raisedAt}]}` for administrators of the building and `null` for everyone else |
| `GET /issues/{id}/history` | The same | `{items: [{sequence, type, visibility, actorRole, occurredAt, category, urgency, reason, origin, applied, code, window, relatedIssueId}]}`, oldest first. Residents get public entries only, without reasons or codes. `origin` is set on `triage_suggested` entries, `applied` on those and on Dispatch entries, `code` on `critical_alert_raised`, Dispatch, `issue_resolved` (the kind) and `issue_reopened` (the reason code) entries, `window` (`{start, end}`) on `booking_confirmed` and `booking_confirmed_manually`, `relatedIssueId` (the other issue) on `duplicate_linked`, `duplicate_rejected` and `duplicate_undone`, which are internal. Roles, never identities |
| `POST /issues/{id}/triage` + `If-Match: "<version>"` + `Idempotency-Key` | Administrators of the building | Body `{category, urgency, reason}`. `200`, `ETag` with the new version, `{issueId, state: "triaged", version, category, urgency, decisionSource: "human"}` |
| `POST /issues/{id}/publication` + `If-Match: "<version>"` + `Idempotency-Key` | Administrators of the building | Body `{summary}`. `200`, `ETag` with the new version, `{issueId, version, summary: {text, publishedAt}}`. Publishing again replaces the summary |
| `POST /issues/{id}/closure` + `If-Match: "<version>"` + `Idempotency-Key` | Administrators of the building | Body `{kind, reason}`: `kind` is `validated` (from `awaiting_validation`; `reason` optional) or `manual` (from any open state; `reason` required). `200`, `ETag` with the new version, `{issueId, state: "resolved", version, kind, reasonCode: null}` |
| `POST /issues/{id}/cancellation` + `If-Match` + `Idempotency-Key` | Administrators of the building | Body `{reason}`, required. From any open state. `200`, `{issueId, state: "cancelled", version, kind: null, reasonCode: null}`. Final |
| `POST /issues/{id}/reopening` + `If-Match` + `Idempotency-Key` | Administrators of the building | Body `{reasonCode, reason}`, both required; codes `problem_returned`, `work_incomplete`, `closed_by_mistake`, `other`. From `resolved` only. `200`, `{issueId, state: "in_triage", version, kind: null, reasonCode}` |
| `GET /issues/{id}/duplicate-candidates` | Administrators of the building | `200`, `ETag` with the version, `{issueId, version, source: "rules", rulesVersion, windowDays, reports, candidates, associations}`. `reports` is the text of the issue's own reports. Each candidate: `{issueId, version, state, areaLabel, createdAt, hoursApart, sharedWords, sameCategory, reports}`, at most 5, the closest match first. Each association, already decided: `{issueId, version, state, areaLabel, createdAt, status, decidedAt, reason}`, with `status` `linked` or `rejected` |
| `POST /issues/{id}/associations` + `If-Match` + `Idempotency-Key` | Administrators of the building | Body `{otherIssueId, otherVersion, action, reason}`, all required: `otherVersion` is the other issue's version as it was shown, `action` is `confirm`, `reject` or `undo`. `200`, `ETag` with the new version, `{issueId, version, otherIssueId, otherVersion, status}`; `status` is `null` after an undo |
| `PUT` / `DELETE /issues/{id}/impact` | Residents of the building, for themselves, once a summary is published | `200`, `{count, mine}`. Safe to repeat |
| `PUT` / `DELETE /issues/{id}/subscription` | Anyone who may see the issue, for themselves | `200`, `{subscribed}`. Safe to repeat |
| `GET /buildings/{id}/areas` | Members of the building | Areas for the report form |

- **Errors** are `application/problem+json` with `code` and `correlationId`:
  - `400 VALIDATION_FAILED` (with `errors[]`) or `INVALID_AREA`
  - `400 VALIDATION_FAILED` without `errors[]`, for a body that is not JSON or has a field of the wrong JSON type. A text field takes a JSON string only: `"reason": 42` is rejected, never stored as `"42"` (`JacksonConfig`)
  - `401 UNAUTHENTICATED`
  - `403 FORBIDDEN`, when the caller can see an issue but may not do this to it: triage, publish, close, cancel, reopen, or read and decide about possible duplicates as a resident, confirm impact as an administrator
  - `403 CSRF_HEADER_REQUIRED`, for a state-changing request without the CSRF header
  - `404 NOT_FOUND`, for anything unknown or outside the caller's scope
  - `405` for any attempt to modify a report, or to set an issue's state directly
  - `409 VERSION_CONFLICT` (with `currentVersion`, `currentState`), `INVALID_TRANSITION` (with `currentState`), `NOT_PUBLISHED` (impact on an issue with no summary yet), `INTERVENTION_ENDING` (reopening while an earlier intervention has not ended yet) or `ASSOCIATION_CONFLICT` (with `currentStatus`: linking or rejecting a pair already decided, or undoing where nothing is)
  - `422 IDEMPOTENCY_KEY_REUSED`
  - `503 DEPENDENCY_UNAVAILABLE`, which never comes with a receipt

  Error bodies never contain the report text or the reason of any decision.
- **CSRF** ([ADR-005](../../documents/adr/ADR-005-authentication-authorisation.md#csrf)). Every `POST`, `PUT`, `PATCH` or `DELETE` must carry the custom header named by `CSRF_HEADER` (default `X-BMC-CSRF`), with any non-blank value. A cross-origin page cannot add it without a CORS pre-flight, and there is no CORS. Reads need no header. The check runs before token validation, so such a request gets `403` even without a token.
- **Idempotency.** The key is scoped per user and operation and kept for 24 hours. The same key and body replay the original result (`201` for a report, `200` for a triage decision, a publication, a closure, a cancellation, a reopening or a decision about a duplicate), including when several retries run at the same time. The same key with a different body gets `422`. A replay of any of these administrator decisions checks the caller's permissions again: an administrator who was revoked since gets the same `404` or `403` as for a new request, not the stored receipt.
- **Triage** (technical design 3.1 and 3.3). Categories: `plumbing`, `electrical`, `lift`, `cleaning`, `structural`, `other`. Urgencies: `low`, `normal`, `high`, `critical`. Reason: 1 to 500 characters, internal.
  - From `received`, `in_triage` or `triaged` to `triaged`; a decision can be corrected by deciding again, and every decision is kept. From any later state: `409 INVALID_TRANSITION`.
  - `If-Match` is the quoted version the administrator was looking at. If the issue changed since: `409 VERSION_CONFLICT`, and nothing is overwritten. Of several decisions based on the same version, exactly one wins.
  - The decision, the issue's next version, the history entry and the `IssueTriaged`, `NotificationRequested` and `IssueStateChanged` outbox rows are one transaction. Events never carry the reason.
  - Works without AI. A suggestion never sets category or urgency, and a late one changes nothing (`Issue.suggestTriage`).
- **Closure** (US-09-02; technical design 3.1). `domain/issue/IssueClosing` checks who may act, then every field, then the version, then the state, like triage.
  - **Resolve.** `validated` only from `awaiting_validation`: before `CompletionReported` reaches Issue it is `409 INVALID_TRANSITION`, and the client shows the last update time. `manual` from any open state, with a justification, also while a booking is pending. Unknown cost never blocks either.
  - **Cancel.** From any open state, with a reason. `cancelled` is final: reopening it is `409 INVALID_TRANSITION`, and a new report is made instead.
  - **Reopen.** Only `resolved`, back to `in_triage`, with a reason code and a reason. Category and urgency stay until someone triages again; the issue is not dispatchable until then. Earlier interventions stay ended in history, and a new one is needed.
  - **The active intervention.** `IssueResolved` and `IssueCancelled` name it (`activeInterventionId`), and Dispatch cancels it or, if the work was reported done, closes it. Dispatch sends no event for that closure (US-09-01), so Issue closes its own copy of a `completion_reported` intervention in the same transaction. Any other one ends through Dispatch's cancellation events, which Issue still follows after the closure without moving the issue. A `CompletionReported` that arrives after the closure is stored as `closed`, because Dispatch closed that intervention with the issue: it refuses a completion once it has handled the closure, so the report came first. Issue's `closed` copy still takes a newer event, such as a rework Dispatch handled before the closure, until Dispatch's own cancellation ends it. Reopening while an earlier intervention has not ended yet is `409 INTERVENTION_ENDING`: the reopened issue must have no active intervention, or the next one would wait for ever.
  - **Writes.** The decision (`closure_decisions`, with actor, reason and resulting version), the issue's next version, a public history entry (`issue_resolved` with the kind, `issue_cancelled`, `issue_reopened` with the code), Issue's copy of an ending intervention and the outbox rows (`IssueResolved`, `IssueCancelled` or `IssueReopened`, its `NotificationRequested`, then `IssueStateChanged`) are one transaction. Reasons are shown to the building's administrators only and never enter an event.
  - **Notifications.** `issue.resolved`, `issue.cancelled` and `issue.reopened` go to the issue's followers, in the closure's transaction, but not to the administrator who acted (see Notifications). They carry only `issueId`: residents' history hides the reason, the kind and the reopening code, so the notification does too.
- **Possible duplicates** (US-05). A suggestion for a person to check. The rules never link, merge, close or reprioritise anything, and send nothing. They run when an administrator asks and store nothing, so a poor or empty answer never holds up reporting or triage.
  - **Candidates** (`domain/issue/DuplicateRules`). Another issue of the same building **and** area, both open, created at most 14 days apart, whose reports share at least 2 terms that are at least 25% of the terms of the shorter one. A term is a word without accents or ending; words of one meaning are one term, in English and Portuguese (`gate`, `door`, `portão`), and so is one thing written in several words (`casa de banho`). Small words, numbers and the words of the area's own name do not count.
  - **Reasons shown.** The same area, the time between the two, the shared words and, if both have it, the same decided category. No score: similar words are no proof.
  - **Buildings never mix.** Building and area are part of the query and checked again by the rules. Linking to an issue of another building is `404`, the same answer as for an unknown ID.
  - **Decisions** (`domain/issue/IssueLinking`). Who may act, then every field, then the other issue, then both versions, then what is already decided. A linked pair is undone before it is rejected, and the other way round.
  - **Writes.** The decision (`association_decisions`: actor, reason, time and both resulting versions; kept for good), what holds for the pair now (`issue_associations`: one row per pair, the lower ID first; undoing deletes it), the next version of **both** issues and one internal history entry on each are one transaction. Both issues are locked in the order of their IDs. No event is written: neither issue changes state. Residents see nothing of it.
  - **How good the rules are.** On 30 synthetic pairs they were not tuned on: **precision 0.71, recall 0.67**, below the 80% US-05 asks for. A first version had 0.73 and 0.80 on 20 other pairs. Wrong suggestions are two faults of one thing or place (the handle and the glass of one door); missed ones use words the rules do not connect (`no hot water` and `boiler`). On the 60 development reports of the [AI evaluation set](../ai-triage/evaluation/README.md), written by someone else and put in one area, they suggest 48 of the 1,770 pairs; one of those is a repeated text. The pairs and the runs are in [`duplicate-pairs/v1`](src/test/resources/duplicate-pairs/v1/README.md).
  - **Not covered.** The same fault reported from two areas, misspellings, other languages, and pairs the administrator finds without a suggestion: the API links any two issues of a building, the client only the suggested ones.
- **Triage suggestions** (US-03, technical design 3.1, 3.3 and 4.4). They arrive in `TriageSuggested`, not through the API: `RecordTriageSuggestionUseCase` is what the queue consumer calls.
  - **Applied.** A suggestion that names the version triage was asked for (`issueVersion` of `TriageRequested`, today always 1), while the issue is `received`, moves it to `in_triage` with the next version. A summary published in between moves the issue's version but not the report the suggestion was computed from, so the suggestion still applies. The suggestion, the issue, the internal `triage_suggested` history entry and the `IssueStateChanged` outbox row are one transaction. A decision sent with the version from before the suggestion gets `409 VERSION_CONFLICT`.
  - **Late.** Any other suggestion (a person already decided, another suggestion was applied, or it names a version triage was never asked for) is stored and gets its own history entry with `applied: false`. It changes no state, version, category or urgency and writes no event.
  - **Never a decision.** `issues.category` and `issues.urgency` stay empty until an administrator decides. Once decided, `suggestion` is `null`; the history keeps every suggestion. A suggestion never reads or changes the critical check.
  - **Once per event.** The event ID is the key of the stored suggestion and is looked up under the issue's lock, so a repeated delivery, even a concurrent one, writes nothing. The `processed_events` table of the shared starter comes with the consumer.
  - **Refused.** An unknown issue (`NotFoundException`), or a category, urgency, origin, rationale (1 to 240 characters) or label that breaks the contract (`ValidationException`): nothing is stored. The consumer will send such an event to the dead-letter queue.
  - **Privacy.** The rationale is written from a private report: only administrators of the building read it, on the issue itself. It is never in a list, a history entry, an event or a log.
- **Sharing with the building** (US-04, access matrix).
  - **Summary.** Plain text, trimmed, 10 to 500 characters; reasons `required`, `too_short`, `too_long`, `invalid_characters`. Only an administrator of the building publishes it. It is the only text about an issue that residents see; the report text stays private. Every published summary is kept.
  - **Version.** Publishing raises the issue's version and nothing else: state, category and urgency stay. `If-Match` and `Idempotency-Key` work as for triage. The summary, the issue's next version, a public `summary_published` history entry and the `IssueSummaryPublished`, `NotificationRequested` and `IssueStateChanged` outbox rows are one transaction. Events carry the summary's ID, never its text.
  - **Visibility.** A published summary makes the issue visible to every member of its building, with what a reporter sees: no reason, no suggestion, public history only. Other buildings, contractors and revoked members get `404`.
  - **Impact.** At most one confirmation per resident and issue; only the count is shown, never who. It changes neither the issue nor its version, and produces no event or history entry. Reporting is not a confirmation. The count, and `mine`, include only the confirmations of people who are active residents of the building now: a confirmation is kept when its author leaves the building, but it counts again only if they return. Administrators see the count and get `403` if they try to confirm.
  - **Subscription.** The caller's own choice, off by default and separate from impact. Turning it off removes no access, and stops only the optional updates (see Notifications).
- **Membership events.** A migration writes no events, so with the seed on, `SeededMembershipAnnouncer` writes `MembershipGranted` (or `MembershipRevoked`) once per membership version, so Dispatch's administrator projection can learn the synthetic administrators (technical design 4.3). `MembershipGranted` carries `validFrom` and, when set, `validUntil`, so Dispatch stops counting a membership when it ends without a second event. The event ID is derived from the membership and its version, so a restart writes nothing twice.
- **One transaction per report.** The report, the issue, the first history entry, the outbox rows (`ReportSubmitted`, its `NotificationRequested` and `TriageRequested`, as CloudEvents JSON, status `pending`) and the key are committed together. The request waits for neither AI nor the broker: the messaging starter publishes the rows later (see Messaging).
- **Messaging** (EN-02-02, [#78](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/78); [ADR-003](../../documents/adr/ADR-003-asynchronous-messaging-rabbitmq.md)). The shared starter (`platform/`) connects to RabbitMQ as the broker user `issue`, which may publish only under `issue.` and read only `issue.inbox` (`infra/rabbitmq`).
  - **Payloads.** `OutboxWriter` builds each event's `data` with the Java types generated from [`contracts/proto`](../../contracts/README.md) (package `pt.isep.bmc.contracts.*.v1`, in `target/generated-sources` at build time) and writes them as proto3 JSON, defaults included. A value that is not decided yet (an issue's category before triage, a membership with no end) is left out, never sent as `null`. A version beyond `int32` stops the write rather than being cut.
    On `issue.inbox`, `TriageSuggestions` and `DispatchEvents` read each event's `data` into its generated type through `ProtoPayloads`, one field at a time, so a message that breaks the contract is refused naming every bad field and why (`invalid_type`, `out_of_range`, `invalid_format`, `required`), never a value. Each field must have the kind its `.proto` gives it, even one Issue does not use, in the forms proto3 JSON allows: an integer may be `1.0`, `1e2` or a string of either, and the well-known types (`Duration`, wrappers such as `Int32Value`, `Struct`) are read in their own JSON form. Fields in lowerCamelCase or by their proto name are read; `null` is a field left out; unknown fields are ignored.
  - **Out.** The publisher sends `pending` outbox rows to `bmc.events` with publisher confirms and marks them `sent`; with the broker down they wait and nothing else stops. `ReportSubmitted`, `IssueTriaged`, `IssueSummaryPublished` and `IssueReopened` (US-09-02) have no consumer outside Issue ([ADR-001](../../documents/adr/ADR-001-backend-boundaries.md), open item), so no queue is bound to them and they stay `pending` (`bmc.messaging.outbox.not-published-types`). `EventRoutingTest` fails the build when a type Issue writes is neither bound in `infra/rabbitmq` nor listed there, because the broker would return it: its events would be parked, stay `pending` and count as outbox lag (EN-02-07).
  - **In.** `adapters/in/messaging` has one handler per event bound to `issue.inbox`: `TriageSuggestedHandler` (read by `TriageSuggestions`) and a `DispatchEventHandler` per Dispatch event (read by `DispatchEvents`). The starter records the event ID in `processed_events` and runs the handler in the same transaction. A message that does not match the contract, or names an unknown issue, goes to `issue.inbox.dlq` at once. `RETRY_LATER` goes back to the queue, and to the dead-letter queue after 5 deliveries: about 10 s, with the starter's 2 s pause between them. That is enough while Dispatch's events arrive in order; a longer wait means the earlier event failed, and both can be replayed from the dead-letter queue in order. Any other failure goes back to the queue too.

- **Critical check** (US-14-02; technical design 5, step 1; [ADR-008](../../documents/adr/ADR-008-ai-triage-service.md), ownership). Issue reads every accepted report with its own rule set, `critical-alerts-v1`, in the transaction that stores the report. No AI, broker or network is involved.
  - **What it is.** Words that may mean danger to people raise an alert for the administrator to review. It is not a diagnosis and sets no urgency or state: the issue is `received` at version 1 and triage is requested as for any report. A report that matches nothing is not thereby safe.
  - **Rules.** Each has a stable code; the client words it.

    | Code | Raised when the report mentions |
    |---|---|
    | `smoke_or_fire` | Smoke, fire, flames, a burning smell or sparks |
    | `gas_smell` | A smell of gas, a gas leak or carbon monoxide |
    | `exposed_wiring` | Exposed, bare, loose or hanging wires or cables |
    | `water_near_electrics` | Water near a socket, a switch, a fuse box or other electrics |
    | `electric_shock` | Someone getting an electric shock |
    | `person_trapped` | A person stuck in a lift |
    | `collapse_risk` | Something that collapsed, or part of a ceiling, wall, balcony or facade that fell |

  - **How a report is read.** In English and Portuguese, without regard to capitals, accents or doubled letters. A negation before the words, in the same clause, cancels a match (`no smell of gas`, `I dont smell gas`, `não há fumo`); between them may stand two small words and any words of the same pattern (`no gas leak`). Portuguese `no` ("in the") before a Portuguese word is not a negation (`no elevador está presa uma pessoa`). Any other wording raises the alert, also when the same words were denied earlier (`no gas leak, but now I smell gas`), because the rules prefer a false alarm to a missed one. Other misspellings are missed. The expected cases are in `CriticalAlertsV1Test`. A change to a rule is a new version of the rule set.
  - **Status.** `completed` names the rule set that ran, with its signals (maybe none). `pending` means the rule set did not run: it failed, or the issue is older than the check. `pending` is never shown as "nothing found", and the database refuses a completed check without a rule set.
  - **When the rule set fails.** The report is stored and answered `201` as usual, the check stays `pending`, and the log names the issue and the exception class, never the report. Reading, manual triage and suggestions work as for any issue.
  - **Pending checks.** At every start, once the service is ready and in the background, it runs the check on the issues still `pending`, once each, so a long list does not hold up reporting. A pass cut short by a shutdown is finished at the next start. The integration tests that share one application turn it off (`bmc.critical-check.pending-at-start=false`); `RestartIT` runs it. A check that then raises an alert moves the issue to the next version, so a decision made on a page that did not show the alert is refused with `409` and the administrator sees the alert first. A check that finds nothing leaves the version as it is. Neither writes an event: the state does not change.
  - **Never cleared.** A signal holds the rule's code, never the words that matched. Signals are only inserted: no suggestion, retry, decision, publication or later run of the check changes or removes one, and the same rule is never raised twice on an issue. Each signal has one internal `critical_alert_raised` history entry with its `code`.
  - **Who sees it.** Administrators of the building only: `criticalCheck` is `null` and the history entries are absent for everyone else.
- **Dispatch events** (US-07-03; technical design 3.1, 3.3). `ApplyDispatchEventUseCase` applies one event under the issue's lock: the event's record, the intervention's projection, the history entry, the issue, `IssueStateChanged` and its `NotificationRequested` rows are one transaction. `adapters/in/messaging/DispatchEvents` reads the CloudEvents message (the intervention is `subject`, its version `aggregateversion`); a message it cannot read is refused with the invalid fields and no values, for the listener to put in the dead-letter queue.
  - **By version, from the full state.** Every event carries the intervention's new state. An event newer than the last one applied for its intervention moves the issue to the state that one stands for: `awaiting_approval`, `sent` and `scheduling_pending` are `in_coordination`; `booked` is `scheduled`; `in_progress` is `in_progress`; `completion_reported` is `awaiting_validation`; `declined` and `cancelled` are `triaged`, with no active intervention; `cancellation_pending` and `closed` leave the state as it is. The version moves, and `IssueStateChanged` is written, only when the state does.
  - **No backward or duplicate effect.** A repeated event ID changes nothing (`DUPLICATE`), also when deliveries race. An event that is not newer, of an intervention that ended, or of a resolved or cancelled issue gets a history entry with `applied: false` and moves nothing (`HISTORY_ONLY`); a closed issue's intervention still ends in the projection, so a reopened issue has none active. Such a late event still gives the projection the contractor it names when the event applied first did not (only `InterventionApproved` and `InterventionTermsChanged` name one).
  - **Booking states.** `BookingStateChanged` is always `HISTORY_ONLY` (reason `booking_only`): a booking is its own aggregate, so the intervention does not move, and the event carries the version of the event that last moved it, which may still be on its way (Dispatch writes `InterventionApproved` and a failed booking with one version).
  - **Waits for an earlier event.** An event of a second intervention while another is active writes nothing (`RETRY_LATER`): Dispatch keeps one active intervention per issue, so the event that ended the first one is still on its way. The listener (#78) delivers it again after a delay, and sends it to the dead-letter queue after its attempts.
  - **Failed.** An event for an unknown issue, another building, or a new intervention of an issue that is not `triaged` is kept in `dispatch_events` with its reason and no effect (`FAILED`). Nothing is retried: the listener acknowledges it.
  - **History.** One entry per event that is not failed: `intervention_approved`, `contractor_accepted`, `contractor_declined`, `booking_confirmed`, `booking_confirmed_manually`, `intervention_started`, `completion_reported`, `rework_requested`, `intervention_cancellation_pending` and `intervention_cancelled` are public; `contractor_counterproposed`, `intervention_terms_changed` and `booking_state_changed` are internal. The actor is the contractor, the administrator, or the system for the calendar and for a cancellation that follows the issue's closure. Codes (the decision, the reason, the booking state) are for administrators; the booked window is public.
  - **Projected states are not fields.** No request sets them: triage is refused with `409 INVALID_TRANSITION` once an intervention is under way, and only Dispatch's events move the issue from `triaged` onwards. The contractor's account is kept from `InterventionApproved` and `InterventionTermsChanged`, but Issue does not notify contractors: the `contractor.*` templates are Dispatch's, which holds the contractors (ADR-007; Notification's `TemplateCatalogue`).
- **Notifications** (US-10-03; technical design 2.1 and 4.4, [ADR-007](../../documents/adr/ADR-007-notification-service.md)). Issue decides who is told, and writes one `NotificationRequested` per event and template to the outbox, in the transaction of the change. Notification only stores and shows them (its [README](../notification/README.md) has the templates). A notification can therefore never undo or hold up a change: Notification reads the request later, from the broker, and a failure there leaves Issue as it is.
  - **Who.** Recipients are read when the change is written, from today's memberships, with the rule that lets a person open the issue (`BuildingAccess.canViewIssue`), so a notification never links to a page that answers `404`:
    - *administrators*: active administrators of the building;
    - *residents*: active residents of the building;
    - *followers*: the people who reported the issue, always (a required update), and the subscribers who may still see it (an optional one, which a person turns off with their subscription). A subscription row alone is not enough: a subscriber who left the building, or a resident of an issue that is not shared, is left out.

    | Event | Template | Told |
    |---|---|---|
    | `ReportSubmitted` | `report.received` | the report's author |
    | `ReportSubmitted` | `issue.reported` | administrators, except one who filed it on a resident's behalf |
    | `IssueTriaged` | `issue.triaged` | followers |
    | `IssueSummaryPublished` | `issue.summary_published` | residents and followers |
    | `ContractorResponded`, `InterventionDeclined` | `intervention.contractor_responded` (`response` is `accept`, `counterpropose` or `decline`) | administrators |
    | `BookingConfirmed` | `booking.confirmed`, with the window | administrators and followers |
    | `BookingStateChanged` `rejected`, `failed` or `discrepancy` | `booking.not_recorded`, priority `high` | administrators |
    | The first cancellation event of a `booked` intervention, unless it follows the issue's closure | `booking.cancelled` | administrators and followers |
    | `CompletionReported` | `intervention.completed` | administrators and followers |
    | `IssueResolved`, `IssueCancelled`, `IssueReopened` | `issue.resolved`, `issue.cancelled`, `issue.reopened`, with `issueId` only | followers |

  - **Not the actor.** The administrator who triaged, published, closed or reopened is not told about their own change.
  - **What residents are told** matches the public history: the negotiation (counterproposals, changed terms) and the calendar's trouble go to administrators only. `InterventionApproved`, `InterventionTermsChanged`, `InterventionStarted` and `ReworkRequested` tell nobody from Issue: they have no template for residents or administrators, and the contractor's are Dispatch's. Neither does a Dispatch event shown in history only because it was late, of an ended intervention or of a closed issue: it is not news. A booking's own change is the exception, since it never moves the intervention.
  - **No text.** Params hold IDs, the lower-case codes above, the area label (left out when longer than 120 characters) and times. Never report text, the triage reason, the summary, notes, terms or costs: the recipient reads those through the API, under authorisation.
  - **Once.** `notificationId` is a name-based UUID of the source event, the template and the part, so the same event always gives the same ID and Notification keeps one notification per recipient. A repeated Dispatch event writes nothing, and an event that waits (`RETRY_LATER`) writes no request until it is applied. More than 500 recipients, Notification's limit, are split into parts of 500.
  - **Envelope.** `subject` is the issue, `aggregateversion` its version, `correlationid` the request's or the Dispatch event's; routing key `issue.NotificationRequested`. `data` is the proto3 JSON of `bmc.notification.v1.NotificationRequested`, with no address or invite link.

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | `localhost`, `3306`, `issue`, `issue`, empty | MySQL |
| `OIDC_ISSUER_URI` | empty | Keycloak realm issuer, as the browser sees it: `https://<public host>/auth/realms/bmc` (set in `compose.yaml`). **When empty, every API call answers `401`** (fail closed) |
| `OIDC_JWK_SET_URI` | `<issuer>/protocol/openid-connect/certs` | Signing keys. In Compose it is the internal address `http://keycloak:8080/auth/realms/bmc/protocol/openid-connect/certs`, so the service does not go out through the edge |
| `OIDC_AUDIENCE` | `bmc-api` | Required `aud`; the realm's `bmc-edge` client adds it with an audience mapper. When blank, the service refuses to start |
| `CSRF_HEADER` | `X-BMC-CSRF` | Header required on state-changing requests. Provisional name until EN01-U6 settles it; the client must send the same one. When blank, the service refuses to start |
| `BMC_SEED_SYNTHETIC` | `false` | `true` loads `db/seed/R__synthetic_fixtures.sql` (synthetic buildings and accounts) and, at every start, writes a `MembershipGranted` outbox event for each seeded membership that has none yet. Never set it in production |
| `RABBITMQ_HOST`, `RABBITMQ_PORT`, `RABBITMQ_USERNAME`, `RABBITMQ_PASSWORD` | `localhost`, `5672`, `issue`, empty | The broker, as Issue's own user (`infra/rabbitmq`) |
| `BMC_MESSAGING_ENABLED` | `true` | `false` starts without the broker: nothing is published or consumed, and the outbox only grows. The tests turn the same switches off in `src/test/resources/application.properties` |
| `MANAGEMENT_PORT` | `8081` | `/healthz` (liveness) and `/readyz` (readiness, includes MySQL). Never routed by Traefik |

The synthetic user IDs in the seed are the IDs of the synthetic accounts in `infra/keycloak/realm/bmc-users-0.json`, which Keycloak puts in the token's `sub`. Keep the two files in step; `scripts/e2e-signin.sh` fails when they drift.

In the browser the service is reached through Traefik's OIDC middleware, which holds the session cookie and adds `Authorization: Bearer <access token>`; without a session the edge itself answers `401` and the request never reaches this service ([ADR-005](../../documents/adr/ADR-005-authentication-authorisation.md)).

## Build and test

```bash
mvn verify   # unit + ArchUnit (surefire, *Test) and MySQL 8.4 integration tests (failsafe, *IT; needs Docker)
```

The build reads `../../contracts/proto` to generate the event types (`protobuf-maven-plugin`, which downloads `protoc` from Maven Central), so run it inside a full checkout. The image is built from the repository root for the same reason.

The integration tests start MySQL with Testcontainers, using the same image pin as `compose.local.yaml`. They sign tokens with a local key served as a JWKS, so the real validation path runs: signature, issuer, audience, expiry and `sub`. They cover:

- the access matrix
- concurrent retries
- a restart
- the database going down
- an empty issuer configuration
- a state-changing request without the CSRF header
- report text never appearing in logs, even at DEBUG
- closure (`IssueClosureIT`): validated and manual resolution, cancellation and reopening over REST, the events Dispatch acts on, permissions, stale versions, replays and two closures from one version, late Dispatch events after a closure, reopening while a cancellation is pending, and a new intervention after a reopening
- possible duplicates (`IssueDuplicatesIT`): the reasons and reports an administrator gets, the same text in another area or building, permissions, linking and undoing with both histories, replays, stale versions, and eight decisions at once from both sides of a pair
- the broker (`MessagingIT`): the image built from `infra/rabbitmq`, Issue as its own broker user, `TriageRequested` and `IssueStateChanged` reaching their queues, `ReportSubmitted` left in the outbox, a suggestion and Dispatch's events applied once each, an unreadable event and one that keeps waiting dead-lettered, and a publish under another prefix refused
- the `NotificationRequested` rows of a report, a triage, a publication and Dispatch's events: recipients, params, envelope, a subscriber who lost access, a repeated event, and no report text or reason (`NotificationRequestIT`)
