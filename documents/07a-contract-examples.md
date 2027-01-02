# Technical Design — Annex A: contract examples

**Status:** illustrative proposal · Sprint 1, deliverable 7 annex · EN-01-02 ([Issue: 14](https://github.com/Phenriquerafael/LABDSOF_G9A/issues/14)), 2026-10-19 · messaging and authorisation examples revised on 2026-10-27 for the EN-01-01 proposal ([#15](https://github.com/Phenriquerafael/LABDSOF_G9A/issues/15)) · not an executable contract

Representative requests, responses, events and errors for the principal journey (J2, with J1 and J3 where they meet it). The rules are in the [Technical Design Sections: 2–4](07-technical-design.md#2-domain-model-and-data-ownership); if this annex and the design disagree, the design wins and this annex must be corrected. All data is synthetic. IDs are UUIDv7-shaped with a readable suffix (`…0101` resident, `…0201` administrator, `…0301` contractor account, `…0401` contractor, `…b001` building). Paths are relative to each service's base path; the edge routes them under `/api/issue/*` and `/api/dispatch/*` ([ADR-004](adr/ADR-004-deployment-contract.md)). Headers are shown only where they matter; the session cookie and the bearer token that Traefik's OIDC plugin adds are omitted.

## 1. Principal journey

### 1.1 Resident submits a report (Issue, J1)

```http
POST /reports
Idempotency-Key: 4b8e6f0c-2d1a-4c55-9a77-3f0e1d2c9a10
X-Correlation-Id: c-7f3a

{ "buildingId": "0199f2a0-0000-7000-8000-00000000b001",
  "areaId": "0199f2a0-0000-7000-8000-00000000a001",
  "text": "Water dripping from the ceiling light in the garage, level -1." }
```

```http
201 Created
ETag: "1"

{ "reportId": "0199f2a1-0000-7000-8000-000000001001",
  "issueId": "0199f2a1-0000-7000-8000-000000002001",
  "state": "received", "version": 1,
  "submittedAt": "2026-11-03T09:12:04Z" }
```

The report, the issue and the `ReportSubmitted` and `TriageRequested` outbox rows are committed together. Repeating the request with the same key returns this same body and creates nothing.

### 1.2 Administrator records the triage decision (Issue)

Issue has recorded the AI triage service's `TriageSuggested` (`in_triage`, version 2). The administrator confirms it with a corrected urgency:

```http
POST /issues/0199f2a1-0000-7000-8000-000000002001/triage
If-Match: "2"
Idempotency-Key: 9d0c…

{ "category": "plumbing", "urgency": "high",
  "reason": "Water near an electrical fitting" }
```

```http
200 OK
ETag: "3"

{ "issueId": "0199f2a1-0000-7000-8000-000000002001",
  "state": "triaged", "version": 3,
  "category": "plumbing", "urgency": "high", "decisionSource": "human" }
```

Added with US-02-01 (2026-11-24), as the Issue service answers. `If-Match` must be the quoted version from the last `ETag` (`"2"`); a missing or malformed one is `400` `VALIDATION_FAILED` with the field `If-Match`. The same `Idempotency-Key` with the same request replays this answer, even after the version has moved on.

The issue afterwards, for an administrator of the building (`GET /issues/{id}`, `ETag: "3"`; `GET /issues` returns `{ "items": [ … ], "page": 0, "size": 20, "hasMore": false }` with the same items, newest first, and `reason` always `null`):

```json
{ "issueId": "0199f2a1-0000-7000-8000-000000002001",
  "buildingId": "0199f2a0-0000-7000-8000-00000000b001", "buildingName": "Synthetic Building A",
  "areaLabel": "Garage level -1",
  "state": "triaged", "version": 3, "createdAt": "2026-11-24T10:00:00Z",
  "triage": { "category": "plumbing", "urgency": "high", "reason": "Water near an electrical fitting",
              "decidedAt": "2026-11-24T10:05:00.120Z", "decisionSource": "human" },
  "suggestion": null }
```

- `triage` is `null` until an administrator decides: an undecided category or urgency is never filled in.
- The resident who reported the issue gets the same answer with `"reason": null`. Anyone else gets `404`.
- `suggestion` is always `null` until suggestions are recorded (US-03-03); it will be `{ category, urgency, origin }` for administrators only.

Its history (`GET /issues/{id}/history`), oldest first. A resident gets the `public` entries only, with `"reason": null`; entries name the actor's role, never the person:

```json
{ "items": [
  { "sequence": 1, "type": "report_received", "visibility": "public", "actorRole": "resident",
    "occurredAt": "2026-11-24T10:00:00Z", "category": null, "urgency": null, "reason": null },
  { "sequence": 2, "type": "triage_suggested", "visibility": "internal", "actorRole": "system",
    "occurredAt": "2026-11-24T10:00:02Z", "category": null, "urgency": null, "reason": null },
  { "sequence": 3, "type": "triage_decided", "visibility": "public", "actorRole": "administrator",
    "occurredAt": "2026-11-24T10:05:00.120Z", "category": "plumbing", "urgency": "high",
    "reason": "Water near an electrical fitting" } ] }
```

Errors of the triage call, all `application/problem+json` and none with a partial update:

| Case | Answer |
|---|---|
| Category or urgency missing or unknown; reason missing, over 500 characters or with control characters | `400` `VALIDATION_FAILED`, `errors: [{ "field": "urgency", "reason": "required" }, …]` (reasons `required`, `invalid`, `too_long`, `invalid_characters`) |
| The caller reported the issue but does not administer the building | `403` `FORBIDDEN` |
| Unknown issue, or one the caller cannot see | `404` `NOT_FOUND` |
| Another decision was stored since the version in `If-Match` | `409` `VERSION_CONFLICT` with `currentVersion` and `currentState` |
| The issue is `in_coordination` or later, or closed | `409` `INVALID_TRANSITION` with `currentState` |
| The same `Idempotency-Key` with a different request | `422` `IDEMPOTENCY_KEY_REUSED` |

### 1.3 Administrator creates and approves an intervention (Dispatch)

```http
GET /contractors?issueId=0199f2a1-0000-7000-8000-000000002001

200 OK
{ "issueId": "0199f2a1-0000-7000-8000-000000002001",
  "criteria": { "category": "plumbing", "issueState": "triaged", "dispatchable": true,
                "eligibility": ["active", "specialisation", "coverage:building"],
                "order": ["score", "displayName", "contractorId"],
                "ranking": { "applied": true, "fallbackReason": null,
                             "weights": { "price": 50, "distance": 30, "availability": 20 },
                             "priceScaleEur": "150", "distanceScaleKm": "30", "availabilityMaxDays": 7 } },
  "items": [
    { "contractorId": "0199f2a0-0000-7000-8000-000000000401",
      "displayName": "Synthetic Plumbing Co.",
      "synthetic": true,
      "specialisations": ["plumbing"],
      "matched": ["specialisation:plumbing", "coverage:building"],
      "unknown": [], "stale": [],
      "price": { "amount": "55.00", "currency": "EUR", "updatedAt": "2026-12-15T09:00:00Z" },
      "distance": { "km": "4.0", "updatedAt": "2026-12-15T09:00:00Z" },
      "availability": { "level": "available", "updatedAt": "2027-01-02T09:00:00Z" },
      "score": { "total": "77.7", "price": "31.7", "distance": "26.0", "availability": "20.0" } },
    { "contractorId": "0199f2a0-0000-7000-8000-00000000e007",
      "displayName": "Synthetic Canal Plumbing",
      "synthetic": true,
      "specialisations": ["plumbing"],
      "matched": ["specialisation:plumbing", "coverage:building"],
      "unknown": ["price"], "stale": [],
      "price": null,
      "distance": { "km": "3.0", "updatedAt": "2026-12-15T09:00:00Z" },
      "availability": { "level": "available", "updatedAt": "2027-01-02T09:00:00Z" },
      "score": null } ] }
```

Two of the answer's contractors are shown. `score` is `null` for a contractor that is not ranked. With fewer than two comparable contractors, every `score` is `null`, `ranking.applied` is `false`, `fallbackReason` is `fewer_than_two_comparable` and `order` is `["displayName", "contractorId"]` (US-12).

```http
POST /interventions
Idempotency-Key: 1f2e…

{ "issueId": "0199f2a1-0000-7000-8000-000000002001",
  "contractorId": "0199f2a0-0000-7000-8000-000000000401",
  "scopeExtract": "Leak above garage light fitting, level -1. Access via management.",
  "window": { "start": "2026-11-05T09:00:00Z", "end": "2026-11-05T12:00:00Z" },
  "terms": "Inspect and repair; report cost if known." }
```

Before writing, Dispatch checks its own projections ([Technical Design §4.3](07-technical-design.md#43-how-dispatch-obtains-trustworthy-authorisation-context)); it does not call Issue. The administrator projection holds an active `administrator` membership of `…0201` (the token's `sub`) for building `…b001`, from an earlier `MembershipGranted`. The issue projection holds the issue at version 3, `dispatchable`, from this `IssueStateChanged`, published by Issue after the triage decision and consumed from `dispatch.inbox`:

```json
{ "specversion": "1.0",
  "id": "0199f2a1-0000-7000-8000-000000006003",
  "type": "IssueStateChanged",
  "source": "issue",
  "subject": "0199f2a1-0000-7000-8000-000000002001",
  "time": "2026-11-03T09:40:27Z",
  "datacontenttype": "application/json",
  "schemaversion": 1,
  "aggregateversion": 3,
  "buildingid": "0199f2a0-0000-7000-8000-00000000b001",
  "correlationid": "c-7f9d",
  "data": { "issueId": "0199f2a1-0000-7000-8000-000000002001",
            "buildingId": "0199f2a0-0000-7000-8000-00000000b001",
            "state": "triaged", "version": 3, "dispatchable": true,
            "category": "plumbing", "urgency": "high",
            "areaLabel": "Garage level -1" } }
```

Routing key `issue.IssueStateChanged`. No raw report text; a published summary would appear only as a reference. If the issue were missing from the projection, or the membership absent, Dispatch would answer `404`; if the issue were not dispatchable, `409` `INVALID_TRANSITION`.

```http
201 Created
ETag: "1"

{ "interventionId": "0199f2a2-0000-7000-8000-000000003001",
  "state": "awaiting_approval", "version": 1, "proposalVersion": 1,
  "contractorId": "0199f2a0-0000-7000-8000-000000000401" }
```

Before approval, the administrator may select another eligible contractor for the draft (added with US-06-01). The terms stay as proposal version 1:

```http
PATCH /interventions/0199f2a2-0000-7000-8000-000000003001
If-Match: "1"
Idempotency-Key: 5c0d…

{ "contractorId": "0199f2a0-0000-7000-8000-000000000402" }

200 OK
ETag: "2"
{ "interventionId": "0199f2a2-0000-7000-8000-000000003001",
  "state": "awaiting_approval", "version": 2,
  "contractorId": "0199f2a0-0000-7000-8000-000000000402" }
```

The approval below follows the `201` directly, without the replacement. After a replacement, `If-Match` carries the new version (`"2"` here).

```http
POST /interventions/0199f2a2-0000-7000-8000-000000003001/approval
If-Match: "1"
Idempotency-Key: 77aa…

{ "proposalVersion": 1 }

200 OK
ETag: "2"
{ "interventionId": "0199f2a2-0000-7000-8000-000000003001",
  "state": "sent", "version": 2, "approvedProposalVersion": 1 }
```

Event written to Dispatch's outbox with the approval, published to `bmc.events` with routing key `dispatch.InterventionApproved` after the commit, and consumed by Issue from `issue.inbox` (CloudEvents 1.0 structured JSON; `data` in the proto3 JSON mapping; [Technical Design §4.4](07-technical-design.md#44-event-contracts)):

```json
{ "specversion": "1.0",
  "id": "0199f2a2-0000-7000-8000-000000005001",
  "type": "InterventionApproved",
  "source": "dispatch",
  "subject": "0199f2a2-0000-7000-8000-000000003001",
  "time": "2026-11-03T10:02:11Z",
  "datacontenttype": "application/json",
  "schemaversion": 1,
  "aggregateversion": 2,
  "buildingid": "0199f2a0-0000-7000-8000-00000000b001",
  "correlationid": "c-81b0",
  "traceparent": "00-<trace-id>-<span-id>-01",
  "data": { "issueId": "0199f2a1-0000-7000-8000-000000002001",
            "contractorUserId": "0199f2a0-0000-7000-8000-000000000301",
            "contractorDisplayName": "Synthetic Plumbing Co.",
            "approvedProposalVersion": 1,
            "interventionState": "sent" } }
```

Issue checks that `issueId` belongs to `buildingid`, records the `id` as a processed event ID and moves the issue to `in_coordination` in one transaction, then acknowledges the message. In the same transaction it writes an outbox row for `NotificationRequested` addressed to `contractorUserId`; it keeps that ID in the projection only to address the contractor's notification for the sent request.

### 1.4 Contractor accepts (Dispatch, J3)

```http
POST /interventions/0199f2a2-0000-7000-8000-000000003001/response
If-Match: "2"
Idempotency-Key: 5c3d…

{ "proposalVersion": 1, "decision": "accept" }

200 OK
ETag: "3"
{ "interventionId": "0199f2a2-0000-7000-8000-000000003001",
  "state": "scheduling_pending", "version": 3, "proposalVersion": 1 }
```

Dispatch authorises this from its own data: the intervention's contractor `…0401` has `userId` `…0301`, which equals the token's `sub`. Event `ContractorResponded` with `data` `{ "issueId": "…2001", "decision": "accept", "proposalVersion": 1, "interventionState": "scheduling_pending" }`.

The contractor may instead decline, with a reason code and an optional note that only the building's administrators see (added with US-07-01):

```http
POST /interventions/0199f2a2-0000-7000-8000-000000003001/response
If-Match: "2"
Idempotency-Key: 6d1e…

{ "proposalVersion": 1, "decision": "decline", "reasonCode": "unavailable",
  "note": "Away until March." }

200 OK
ETag: "3"
{ "interventionId": "0199f2a2-0000-7000-8000-000000003001",
  "state": "declined", "version": 3, "proposalVersion": 1 }
```

Event `InterventionDeclined` with `data` `{ "issueId": "…2001", "reasonCode": "unavailable", "interventionState": "declined" }`: the note stays in Dispatch. Or counterpropose, keeping the administrator's scope extract; the new version needs the administrator's approval, which then agrees the terms without a second acceptance:

```http
POST /interventions/0199f2a2-0000-7000-8000-000000003001/response
If-Match: "2"
Idempotency-Key: 7e2f…

{ "proposalVersion": 1, "decision": "counterpropose",
  "window": { "start": "2026-11-06T09:00:00Z", "end": "2026-11-06T11:00:00Z" },
  "terms": "Friday morning; parts extra.",
  "proposedCost": { "amount": "85.00", "currency": "EUR" } }

200 OK
ETag: "3"
{ "interventionId": "0199f2a2-0000-7000-8000-000000003001",
  "state": "awaiting_approval", "version": 3, "proposalVersion": 2 }
```

### 1.5 Booking with a timeout and reconciliation (Dispatch ↔ calendar simulator)

```http
POST /bookings
Idempotency-Key: 0199f2a2-0000-7000-8000-000000004001

{ "requestId": "0199f2a2-0000-7000-8000-000000004001",
  "contractorRef": "SIM-CTR-17",
  "window": { "start": "2026-11-05T09:00:00Z", "end": "2026-11-05T12:00:00Z" },
  "buildingCode": "B-001",
  "summary": "Plumbing intervention" }
```

As built in US-08-01, Dispatch sends the building ID as `buildingCode` and a summary made from the category only, and stores both, so every re-send is the same request. No answer within 5 s, so the booking becomes `uncertain`. Before any re-send, Dispatch reconciles:

```http
GET /bookings?requestId=0199f2a2-0000-7000-8000-000000004001

200 OK
{ "items": [ { "requestId": "0199f2a2-0000-7000-8000-000000004001",
               "externalRef": "SIM-BK-55821", "status": "confirmed",
               "window": { "start": "2026-11-05T09:00:00Z", "end": "2026-11-05T12:00:00Z" } } ] }
```

The booking was created before the timeout. Dispatch stores `externalRef`, marks the booking `confirmed` (source `calendar`), moves the intervention to `booked` and emits `BookingConfirmed`. Nothing is re-sent, so there is one booking. The event is shown below in the EN-01-02 envelope form for brevity; on the wire it is a CloudEvents message mapped as in 1.3.

```json
{ "eventId": "0199f2a2-0000-7000-8000-000000005002",
  "eventType": "BookingConfirmed", "schemaVersion": 1,
  "aggregateId": "0199f2a2-0000-7000-8000-000000003001", "aggregateVersion": 4,
  "buildingId": "0199f2a0-0000-7000-8000-00000000b001",
  "occurredAt": "2026-11-03T10:05:40Z", "correlationId": "c-81b0",
  "payload": { "issueId": "0199f2a1-0000-7000-8000-000000002001",
               "window": { "start": "2026-11-05T09:00:00Z", "end": "2026-11-05T12:00:00Z" },
               "source": "calendar", "interventionState": "booked" } }
```

### 1.6 Completion and closure

```http
POST /interventions/0199f2a2-0000-7000-8000-000000003001/completion
If-Match: "4"
Idempotency-Key: 8e1b…

{ "summary": "Replaced cracked pipe joint; light fitting dried and tested.",
  "performedAt": "2026-11-05T11:40:00Z" }

200 OK
ETag: "5"
{ "interventionId": "0199f2a2-0000-7000-8000-000000003001",
  "state": "completion_reported", "version": 5 }
```

As built in US-09-01, an administrator reporting for the contractor adds a `reason`; a cost comes with US-11. `CompletionReported` carries only `issueId` and `interventionState`: the summary stays in Dispatch.

After `CompletionReported` reaches Issue (issue `awaiting_validation`, version 6):

```http
POST /issues/0199f2a1-0000-7000-8000-000000002001/closure
If-Match: "6"
Idempotency-Key: 2a9f…

{ "kind": "validated", "reason": "Completion checked with the building caretaker" }

200 OK
ETag: "7"
{ "state": "resolved", "version": 7, "resolution": { "kind": "validated" } }
```

Issue emits `IssueResolved`. Dispatch moves the intervention to `closed`. Residents see the public history entries (received, triaged, scheduled for 5 Nov, resolved), but not the cost, contractor notes or internal reasons.

## 2. Error examples

Stale version (another administrator approved first):

```http
409 Conflict
Content-Type: application/problem+json

{ "type": "https://bmc.example/problems/version-conflict",
  "title": "The resource changed since you loaded it",
  "status": 409, "code": "VERSION_CONFLICT",
  "currentVersion": 2, "currentState": "sent",
  "correlationId": "c-81b4" }
```

Resident of another building reads an issue: the answer does not reveal that the issue exists.

```http
404 Not Found
Content-Type: application/problem+json

{ "type": "https://bmc.example/problems/not-found",
  "title": "Not found", "status": 404, "code": "NOT_FOUND",
  "correlationId": "c-90aa" }
```

Dispatch's own database is unavailable when an administrator approves: nothing is changed. (With the projection in [Technical Design §4.3](07-technical-design.md#43-how-dispatch-obtains-trustworthy-authorisation-context), Issue being down no longer causes this error; see W7.)

```http
503 Service Unavailable
Content-Type: application/problem+json
Retry-After: 5

{ "type": "https://bmc.example/problems/dependency-unavailable",
  "title": "The request could not be completed; nothing was changed",
  "status": 503, "code": "DEPENDENCY_UNAVAILABLE",
  "correlationId": "c-91c2" }
```

Idempotency key reused with a different body:

```http
422 Unprocessable Content
Content-Type: application/problem+json

{ "type": "https://bmc.example/problems/idempotency-key-reused",
  "title": "This key was already used for a different request",
  "status": 422, "code": "IDEMPOTENCY_KEY_REUSED",
  "correlationId": "c-92d0" }
```

`bmc.example` is a placeholder domain for problem types. The final type URIs are set with the OpenAPI.

## 3. Review walkthrough

The EN-01-02 verification asks the reviewer to walk one successful journey and the failure and denied-access scenarios through the model and contracts. Each row names the expected outcome and the rule that produces it.

| # | Scenario | Expected outcome | Rule |
|---|---|---|---|
| W1 | 1.1–1.6 end to end | Issue `received` → `in_triage` → `triaged` → `in_coordination` → `scheduled` → `awaiting_validation` → `resolved`; intervention `awaiting_approval` → `sent` → `scheduling_pending` → `booked` → `completion_reported` → `closed`; one booking | Design 3.1, 3.2 |
| W2 | AI times out during triage | After two 10 s attempts the AI triage service publishes the rules result with origin `fallback`; if no `TriageSuggested` arrives within 2 min, Issue stays `received` and shows “triage pending — classify manually”; administrator triages manually; a late suggestion does not overwrite the decision | 3.1, 3.3, 4.6, NFR-03 |
| W3 | Resident of building B reads or confirms impact on an issue in building A | `404`; no count change | 4.1, [access matrix](09-security-privacy.md#2-proposed-access-matrix), T-01 |
| W4 | Contractor calls approval, responds to an intervention not assigned to them, or reads `GET /issues/{id}` on Issue | `403` for approval; `404` for the unassigned intervention; `404` on Issue, where contractors have no membership (their view is `GET /interventions?assigned=me`) | 4.2, 4.3 step 2, T-02 |
| W5 | Client sends a `buildingId` it administers with an issue from another building | Ignored; Dispatch takes the building from its issue projection, where the administrator projection has no membership for that building, so `404` | 4.3 steps 1 and 3 |
| W6 | Administrator membership revoked after the intervention was created | Once `MembershipRevoked` has been applied to Dispatch's projection, the next administrator command on it returns `404`. Before that (revocation delay, normally seconds, longer while the broker or Dispatch's consumer is down) the command is still accepted; the freshness metric shows the lag | 4.3 steps 4 and 6, T-12 |
| W7 | Issue down during approval | Approval succeeds from Dispatch's projection; `InterventionApproved` waits in `issue.inbox` and is applied by version when Issue returns; contractor responses also work; residents see the change late | 4.3 steps 2 and 3, design 6 |
| W8 | Approval sent twice (double click, same key), and by two administrators (different keys) | Same key: same result. Different keys: one `200` and one `409`. One request is sent in both cases | 3.3 |
| W9 | Contractor counterproposes | New version, `awaiting_approval`; approving it moves to `scheduling_pending` without a second acceptance | 3.2 |
| W10 | Calendar returns a conflict | Booking `rejected`; intervention stays `scheduling_pending` with the reason; manual booking confirmation possible and shown as manual | 4.5 |
| W11 | Calendar timeout after creation (1.5); repeated delivery of `BookingConfirmed` to Issue; `BookingConfirmed` (version 4) arriving before `InterventionApproved` (version 2) | One booking; the duplicate `eventId` is acknowledged without effect; the issue moves from `triaged` to `scheduled` and the late version 2 goes into history only | 4.5, 3.3 “Applying Dispatch events”, NFR-11 |
| W12 | Simulator restarts and loses the booking | Reconciliation marks it `discrepancy` for the administrator; it is not silently recreated | 4.5 |
| W13 | Administrator closes the issue manually while the intervention is `booked` | Issue `resolved` (manual); intervention `cancellation_pending` until the external cancellation succeeds, then `cancelled` | 3.1, 3.2 |
| W14 | Validated closure attempted before `CompletionReported` arrives | `409` `INVALID_TRANSITION`; the UI shows the last update time | 3.3 |
| W15 | Reopening a `resolved` issue, and a `cancelled` one | `resolved`: `in_triage` with reason, earlier intervention stays `closed`. `cancelled`: `409` | 3.1 |
| W16 | RabbitMQ down for 10 minutes; separately, Issue's consumer failing on one message | Broker down: user requests still succeed; events stay as `pending` outbox rows, retried with backoff without a limit, and are published when the broker returns; outbox lag is visible and alerted; Issue shows the last update time. Consumer failing: the message is redelivered up to 5 times, then moved to `issue.inbox.dlq` (DLQ depth alerted); after the fault is fixed it is replayed by the runbook step, and the processed event ID prevents a double effect | 4.6, 5, NFR-04 |
| W17 | `MembershipGranted` (membership version 1) fails, goes to `dispatch.inbox.dlq` and is replayed by the runbook after `MembershipRevoked` (version 2) has been applied; separately, plain redelivery reorders the two | The older grant is acknowledged and ignored, because the projection already holds version 2; the administrator stays inactive in Dispatch and the next administrator command returns `404` | 4.3 steps 3 and 9, T-12 |

Record the reviewer, date and any rule changes in the pull request and in the [EN-01-02 completion record](backlog/tasks/EN-01-02-define-domain-and-contracts.md#completion-record).
