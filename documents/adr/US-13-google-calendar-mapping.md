# US-13 — Google Calendar behind CalendarPort: request and answer mapping

**Status:** Reviewed by Ricardo and merged on 2026-12-31 ([#228](https://github.com/LABSOFT-G9/LABDSOF_G9A/pull/228)), for [US-13](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/64). The adapter ran against a Google test calendar on 2026-12-28 (section 8). It is not enabled in any deployed environment: see the [deferral record](../backlog/tasks/US-13-integrate-a-real-calendar.md#deferral-record-2026-12-28).
**Date:** 2026-12-20
**Author:** Afonso (P3, BA/PO, intervention backend), owner of US-13; drafting and source reading AI-assisted
**Reviewer:** Ricardo (P2), who proposed [ADR-006](ADR-006-calendar-simulator.md)
**Related:** [ADR-006](ADR-006-calendar-simulator.md), [technical design §4.5–§4.6 and §6](../07-technical-design.md#45-calendarsimulator-contract-outline), [US-13 draft](../backlog/tasks/US-13-integrate-a-real-calendar.md), [Dispatch README](../../services/dispatch/README.md), EN01-U2 item (14) in the [register](../planning/decisions-and-feedback.md)

ADR-006 chose Google Calendar as the live system's calendar and left "how Google's answers map to the outcomes in design §4.5" as a spike item. This document is that mapping. It answers US-13's first acceptance criterion and the questions in its Ready section: the Google requests, how each answer becomes one of the `CalendarReply` outcomes that `BookingWorker` already applies, authentication, the failure examples, and what is still unknown. The booking workflow of US-08 does not change. Only a second adapter is added behind the same port.

Sources are E87 and E91–E95 in the [evidence register](README.md#us-13-google-calendar-mapping-accessed-2026-12-20). In the text, **sourced** marks a fact quoted from Google's documentation, **proposal** marks a choice of ours, **to verify** marks something neither the documentation read nor the test calendar has settled, and **observed** marks what the test calendar showed on 2026-12-28 (section 8).

## 1. Why the real integration, which provider, which calendar

- **Why.** ADR-006 (revised 2026-11-01) makes Google Calendar the external system of the live system. The simulator stays for tests, offline work and the §6.5/§6.8 failure demonstrations, because Google's failures cannot be forced on demand. US-13 is that adapter. It is a Could story: if the access or the capacity are missing, it is deferred and recorded as such (US-13, last criterion), without claiming real synchronisation.
- **Provider.** Google Calendar API v3 over HTTPS (E87, E91).
- **Test calendar (proposal).** A dedicated secondary calendar in a demonstration Google account, never a team member's personal calendar. It is shared with a service account of a dedicated Google Cloud project, with permission to change events. It holds only BMC's test bookings. Its ID and the service account's key are supplied outside Git (section 3). Both have existed since 2026-12-28.

## 2. Is US-13 blocked?

Checked on 2026-12-20; the row on the Google project was updated on 2026-12-28.

| Dependency | State | Blocks |
|---|---|---|
| US-08 (`CalendarPort`, the simulator adapter, the booking worker and its outcomes) | Done: [#60](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/60), [#103](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/103) and [#104](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/104) closed, [PR #161](https://github.com/LABSOFT-G9/LABDSOF_G9A/pull/161) merged | Nothing |
| ADR-006 | Proposed, like every ADR in this repository; US-08 was built on it | Nothing; this mapping is the spike item the ADR asks for |
| Request and answer mapping, authentication, failure examples | This document | Ready, until it is reviewed |
| Owner and reviewer | Owner Afonso (assigned on 2026-12-06); reviewer to agree | Ready |
| Estimate | 8 SP recorded in the issue | Nothing |
| Google Cloud project, Calendar API enabled, service account and key, shared test calendar | Created by the owner by 2026-12-28; details kept outside Git | Nothing |
| `egress` network for Dispatch ([ADR-004](ADR-004-deployment-contract.md)) | Dispatch is not on it yet | Only a deployed Google adapter; local and CI tests do not need it |

**Conclusion:** nothing blocks starting. Ready needs this mapping reviewed and a reviewer agreed. The live check needed the Google project and calendar, which the owner has since created.

## 3. Configuration and credentials

| Setting (proposal) | Default | Purpose |
|---|---|---|
| `CALENDAR_PROVIDER` (`bmc.calendar.provider`) | `simulator` | `simulator` or `google`. The simulator stays the default, so tests, CI and the local stack are unchanged |
| `CALENDAR_BASE_URL` | `http://calendar-sim:8080` | Unchanged: the simulator |
| `CALENDAR_GOOGLE_CALENDAR_ID` | none | The one calendar a deployment books into. Server configuration only: no API takes a calendar from a request |
| `CALENDAR_GOOGLE_CREDENTIALS_FILE` | none | Path to the service account's JSON key, mounted as a secret file. Never in Git, in an image, in an environment value or in a log |
| Timeout | 5 s | The same per-call timeout as the simulator ([§4.6](../07-technical-design.md#46-retry-timeout-and-lease-values-proposal)) |

- **Authentication (proposal).** A service account, not an OAuth client: there is no user to sign in, and the booking worker runs unattended. Google describes service accounts as the way "an application uses Google APIs to work with its own data rather than a user's data" (sourced, E95). The calendar is shared with the service account, so no domain-wide delegation is needed. The adapter never adds attendees: "Service accounts need to use domain-wide delegation of authority to populate the attendee list" (sourced, E91).
- **Scope.** Google advises "the most narrowly focused scope possible" (sourced, E93). The insert, get and delete methods each accept `calendar.events`, `calendar.app.created` or `calendar.events.owned` (sourced, E91). `calendar.events.owned` covers only "Google calendars you own" (sourced, E93), and a calendar shared with the service account is owned by the demo account. So the proposal is `https://www.googleapis.com/auth/calendar.events`. A narrower alternative is `calendar.app.created`: the service account creates the secondary calendar itself, then shares it with the demonstration account to view it. Whether that scope also allows the sharing is **to verify**.
- **Key handling.** "You must store and manage private keys securely in both development and production environments", and Google keeps only the public key (sourced, E95). Proposed procedure:
  - **Renewal:** create a new key, replace the secret file, restart Dispatch, delete the old key.
  - **Revocation:** delete the key, or remove the calendar's share with the service account.
  - **Removal after verification** (US-13): delete the test events, remove the share, delete the key.

  Neither the key nor an access token is ever logged. A log line carries the operation, the HTTP status and Google's `reason`, never a request or answer body.

## 4. Requests

`BookingCall` stays as it is: booking ID, contractor's calendar reference, window, building code, summary (no names, addresses or report text, as US-08 built it).

| `CalendarPort` | Google request | Notes |
|---|---|---|
| `create(call)` | `POST https://www.googleapis.com/calendar/v3/calendars/{calendarId}/events?sendUpdates=none` (E91) | The event ID is the booking ID |
| `find(id, requested)` | `GET …/calendars/{calendarId}/events/{eventId}` (E91) | Never a search across the calendar |
| `cancel(externalRef, id)` | `DELETE …/calendars/{calendarId}/events/{externalRef}?sendUpdates=none` (E91) | `externalRef` is the event ID |

**Event ID.** The booking ID's UUID in lowercase hex, without hyphens: 32 characters from 0–9 and a–f, within base32hex (a–v, 0–9) and the 5–1024 length (sourced, E87). The same booking ID always gives the same event ID, so it plays the part of the simulator's `Idempotency-Key`. The ID is not the `iCalUID`, and "only one of them should be supplied at event creation time" (sourced, E91), so only `id` is sent.

**Event body (proposal):**

| Field | Value | Why |
|---|---|---|
| `id` | Booking ID, as above | Idempotency and lookup |
| `summary` | `call.summary()`, for example "Plumbing intervention" | Already free of private text |
| `start.dateTime`, `end.dateTime` | The window in UTC, RFC 3339 with `Z` | "A time zone offset is required unless a time zone is explicitly specified in `timeZone`" (sourced, E91) |
| `extendedProperties.private` | `bmcBookingId` (the UUID with hyphens), `contractorRef`, `buildingCode` | These are "private to the copy of the event that appears on this calendar" (sourced, E91). `bmcBookingId` is the echo that the simulator's `requestId` gives |
| `visibility` | `private` | Only the calendar's own users see details |
| `description`, `attendees`, `location` | Not sent | Nothing else is needed; no attendees (section 3) |

`sendUpdates` defaults to `externalOnly` for insert and delete. Google warns that `none` can have significant adverse effects (sourced, E91), but that is about guests not being told, and these events have no guests. So `none` changes nothing today. It still guarantees that no email ever goes out if attendees are added later.

## 5. Answers mapped to the outcomes

Every answer becomes a `CalendarReply`, so `BookingWorker` and `Booking.afterReply` apply it exactly as they apply the simulator's. Network failures are classified as the simulator adapter already does:
- A connection timeout or a refused connection is `Unavailable`: nothing was sent.
- A read timeout or a connection broken after sending is `Unknown`.
- A body that cannot be read is `Unknown`.

### 5.1 `create`

| Google answer | Reply | Why |
|---|---|---|
| `200` with the expected `id`, `status: confirmed`, `extendedProperties.private.bmcBookingId` equal to the booking ID, and `start`/`end` equal to the window as instants | `Booked(id)` | The same validity check as the simulator's `2xx` (§4.5). Times are compared as instants, so an answer in the calendar's own offset still matches. Observed: Google answered in UTC, with `Z` |
| `200` that fails any of those checks | `Unknown` | Reconcile before any re-send, as with an invalid `2xx` from the simulator |
| `409` `duplicate`, "The requested identifier already exists." | `Unknown` | Sourced (E92). With our ID, an existing event is almost certainly our own earlier create, for example one that timed out. So it is looked up (`find`), never treated as a slot conflict. A cancelled event keeps its ID taken. The lookup then finds it `cancelled`, and the booking fails with `cancelled_at_provider`, as with the simulator. The administrator can ask again, with a new booking ID |
| `400` (for example "The specified time range is empty.") | `Defect` | Sourced (E92): a permanent error, "do not retry". Dispatch sent something invalid. Logged as an error, never retried (`failed`, `contract_defect`) |
| `401` Invalid Credentials | `Unavailable` | Sourced (E92): the access token expired or is invalid. The credential library gets a new token. If the key was revoked, the booking stays `requested`, is retried with the US-08 backoff, then `failed` (`retries_exhausted`, needs manual action), and an error is logged for operators. That is the "expired/revoked access" case of US-13. Observed: with the key deleted, the failure comes earlier, when asking for a token, with the same outcome |
| `403` `rateLimitExceeded`, `userRateLimitExceeded`, `quotaExceeded`; `429` | `Unavailable` | Sourced (E92): back off and retry. Retrying the create is safe: if the first request did create the event, the next create answers `409`, which leads to a lookup. Detecting that ID collision is best effort (E87) |
| Other `403` (no permission to write to the calendar) | `Unavailable` + error log | Nothing created. A configuration problem for operators. Handled like revoked access |
| `404` (the calendar does not exist or is not shared) | `Unavailable` + error log | Sourced (E92): `404` covers "a calendar the user cannot access". Configuration, as above |
| `500` Backend Error, any other `5xx` | `Unknown` | Sourced (E92): "An unexpected error occurred". Unlike the simulator's `503`, nothing says that the event was not created, so the booking is looked up before any re-send |
| Any other status | `Unknown` | As in the simulator adapter |

**`Conflict` is not produced by the Google adapter** (proposal, a point for review). Google's insert accepts any slot in the pages read; refusing an overlapping event is not documented, and an overlapping insert succeeded (observed). The `409` that Google documents for a "conflict" applies only to batched requests (sourced, E92), which the adapter does not use. A check before creating would have to search the contractor's events in the window, which is racy and reads more of the calendar. So the slot-conflict path (`rejected`, `slot_conflict`, design W10) stays demonstrable with the simulator only, and this is recorded as a limitation of the Google adapter. A calendar slot never proved contractor availability anyway: acceptance comes first (§3.2).

### 5.2 `find`

| Google answer | Reply | Why |
|---|---|---|
| `200`, `status: cancelled` | `Cancelled` | Sourced (E91): `cancelled` means "The event is cancelled (deleted)", and "The get method always returns them". "Deleted events are only guaranteed to have the `id` field populated", so the echo is not required here: the event ID is the booking's own |
| `200`, `status: confirmed`, matching `bmcBookingId`, window equal | `Booked(id)` | — |
| `200`, `status: confirmed`, matching `bmcBookingId`, another window or none readable | `Mismatched(id)` | Never `confirmed`, as in US-08 (`window_mismatch`). For example, someone moved the event in Google Calendar by hand |
| `200`, `status: tentative`, or without our `bmcBookingId` | `Unknown` + error log | Not a booking Dispatch made as it stands; looked up again later, never confirmed |
| `404`, then the access check confirms the calendar is reachable | `Absent` | See the access check below |
| `404`, and the access check fails | `Unavailable` + error log | Revoked access must never look like a missing booking |
| `410` `deleted` | `Cancelled` | Sourced (E92): "Resource has been deleted" |
| `401`, `403`, `429`, `5xx` | `Unavailable` | Reading changes nothing, so retrying is safe |
| Read timeout | `Unknown` | As the simulator adapter does |

**Access check after a `404` (proposal).** A `404` covers both "never existed" and "a calendar the user cannot access" (sourced, E92). Without a check, revoked access would make every confirmed booking a `discrepancy` (`missing_at_provider`) on its next verification. So after a `404`, the adapter lists the calendar's events with `privateExtendedProperty=bmcBookingId=<booking ID>` and `showDeleted=true` (both parameters sourced, E91):
- A `200` proves the calendar is reachable. If the list is empty, the reply is `Absent`; if it holds our event, the event is read from the list.
- Any other answer gives `Unavailable`.

The list only returns events tagged with this booking's ID, so the adapter never reads unrelated events (US-13, criterion 7). Observed: the list answers `200` with an empty list when the calendar is reachable, and `404` `notFound` for a calendar that does not exist. It answers the same `404` once the share is removed (observed).

### 5.3 `cancel`

| Google answer | Reply | Why |
|---|---|---|
| `2xx`; the body is empty (sourced, E91) | `Cancelled` | — |
| `410` `deleted` | `Cancelled` | Sourced (E92): a 410 "can also occur if a request attempts to delete an event that has already been deleted", and "no further action is necessary" |
| `404`, the access check confirms the calendar is reachable | `UnknownReference` | As the simulator's `404`: the intervention is cancelled |
| `404`, the access check fails | `Unavailable` + error log | Cancellation stays pending, without an attempt limit, as in US-08 |
| `400` | `Defect` | The intervention is cancelled and the booking left as a `discrepancy` (`cancel_refused`) to remove by hand, as in US-08 |
| `401`, `403`, `429`, `5xx` | `Unavailable` | Retried without a limit, as in US-08 |
| Read timeout | `Unknown` | Retried; the next delete answers `410` if the first one succeeded |

## 6. Duplicates and reconciliation with Google

- **Reconcile before any re-send:** unchanged. After a timeout, a `409` `duplicate` or a `5xx`, the worker looks the event up by its ID before creating again.
- **Still best effort.** Google writes that "we cannot guarantee that ID collisions will be detected at event creation time" (sourced, E87). A create that timed out may also complete after the lookup found nothing. So a duplicate is unlikely, but not excluded, as [§4.5](../07-technical-design.md#45-calendarsimulator-contract-outline) already says. A duplicate would be a second event with the same ID. Whether Google can ever store one is not settled. In the live tests a repeated create was always refused (`409` `duplicate`), also after a lost answer (observed). NFR-11's strict "at most one booking" stays proven with the simulator only.
- **Manual confirmation** is unchanged: it is never shown as provider synchronisation, and the request still outstanding is looked up until Google answers (`found_after_manual`).
- **Manual edits in Google Calendar.** A moved event becomes `Mismatched` (`window_mismatch`) at the next check. A deleted event becomes `Cancelled`, which is a `discrepancy` (`missing_at_provider`) for a confirmed booking. Neither is ever recreated.

## 7. Switching provider

A booking made with one provider must not be sent or looked up through the other. Otherwise a switch from the simulator to Google would find every earlier booking absent and re-create it. Implemented as follows (Dispatch migration V8):
- A `calendar_provider` column on bookings, set when the worker first takes the booking, before any call. It stays empty while nothing has been sent anywhere, so a booking saved but never sent goes to whichever provider is active. This differs from the first proposal (set when the booking is saved), which would have held such bookings back for no reason.
- The worker takes only bookings of the active provider, or not yet sent, and never claims a booking for another provider.
- A booking of another provider keeps its state, reference and pending action (lookup, check or cancellation) until someone switches back. There is no procedure to finish it by hand. The API shows the provider as `booking.calendar`. An intervention cancelled meanwhile stays `cancellation_pending`, and its issue cannot get another intervention.
- **Known gap** (found in the review of [#230](https://github.com/LABSOFT-G9/LABDSOF_G9A/pull/230)): the API does not say whether a booking's calendar is the active one. After a switch, a check on demand is accepted but never runs, and the client keeps polling. To fix before Google is enabled anywhere: a flag such as `calendarActive`, or refusing the check.
- The migration marks every existing booking as the simulator's, the only provider until then.

Switching configuration therefore never recreates a booking (US-13, criterion 8). To disable Google safely:
1. Keep Google active, with the key and the share, until no Google booking still needs it. The [Dispatch README](../../services/dispatch/README.md#configuration) has the query.
2. Set `CALENDAR_PROVIDER=simulator` and restart Dispatch.
3. Run the query again. If a booking was sent just before the restart, switch back and repeat.
4. Only then remove the key and the share (section 3).

The Google bookings keep their event IDs for later reconciliation.

## 8. Verification against the test calendar

Run on 2026-12-28 by Afonso, AI-assisted, with the scope `calendar.events`: `GoogleCalendarAdapterIT` (4 tests, 0 failures), and a script that made the same requests directly to read Google's raw answers. The test bookings were deleted and no event was left. These are observations of one calendar on one day, not guarantees by Google.

| # | Check | Result |
|---|---|---|
| 1 | A create with our event ID, a get and a delete | As in section 5: `200` `confirmed`, `200`, `204`. Times came back in UTC, with `Z` |
| 2 | An overlapping create | Accepted: two bookings of the same window were both `200` |
| 3 | A repeated create with the same ID | `409` `duplicate`, then found by its ID |
| 4 | A create whose answer is lost, then reconciliation | One event: found by its ID, and a re-send was refused. A local relay passed the create to Google and held back Google's `200` until the adapter's timeout |
| 5 | A create after a delete, with the same ID | `409` `duplicate`: the ID stays taken |
| 6 | A get after a delete; a second delete | `200` with `status: cancelled`; `410` `deleted` |
| 7 | An event that does not exist, in a reachable calendar | `404` `notFound`; the access check then answers `200` with an empty list, so the booking is `Absent` |
| 8 | A calendar that does not exist | `404` `notFound`, also for the list. The adapter reads that as no access |
| 9 | The scope `calendar.events` | Enough for every request above |
| 10 | The narrower scope `calendar.app.created` | Not enough for this calendar, which the service account did not create: `404` `notFound`. A calendar created by the service account itself was not tried |
| 11 | With the share removed: the access check fails, and no booking looks missing | `404` `notFound` for the insert, get, delete and list. The adapter answered `Unavailable` to a create, a lookup and a cancellation (`GoogleCalendarRemovedAccessIT`), so no booking becomes a `discrepancy` |
| 12 | With the key deleted | No `401`: Google's token endpoint refuses a new access token (`400` `invalid_grant`), so no calendar request is sent. The adapter answered `Unavailable` to a create, a lookup and a cancellation (`GoogleCalendarRemovedAccessIT`). An access token issued before the deletion was not tried |

Checks 11 and 12 were run while removing the test access (section 3): the share was removed and the key deleted on 2026-12-28.

These cannot be forced on Google either, and are shown with the local stub and the simulator only: rate limits (`403`, `429`), `5xx`, and a late answer.

Quota is not a concern at this size: 600 requests per minute per user per project and 10,000 per project (sourced, E94). A booking takes a few calls. Google also says "Operational limits might be triggered at any time, such as if you attempt to write to a single calendar in quick succession" (sourced, E94). That is the `403`/`429` path above.

## 9. Implementation outline (proposal)

1. **Adapter.** `GoogleCalendarAdapter` in `adapters.out.calendar`, beside the simulator adapter, selected by `bmc.calendar.provider`.
   - It uses the JDK `HttpClient`, like the simulator adapter, so that timeouts and status classification stay in our code.
   - It uses Google's auth library only to obtain and refresh the service account's access token. That library is a new dependency, to agree in review.
2. **Tests against a local stub.** One test per row of section 5, answering as Google does. The US-08 contract scenarios run against both adapters (`BookingIT` with the simulator adapter, `GoogleBookingScenariosTest` with the Google one, both against local stand-ins):
   - success;
   - a repeated request;
   - a timeout after creation, then a late confirmation;
   - a manual action;
   - a cancellation;
   - revoked access.
3. **Live test.** `GoogleCalendarAdapterIT`, run only when the calendar ID and the key file are set, like `SimulatorCalendarAdapterIT`. Never run in CI.
4. **Provider column.** The `calendar_provider` column and the worker filter (section 7), with a Flyway migration. Done.
5. **Documentation.**
   - The Dispatch README: configuration, disabling Google, removing test access.
   - A short "selected / deferred" record in US-13: [written](../backlog/tasks/US-13-integrate-a-real-calendar.md#deferral-record-2026-12-28).
   - The `egress` network and the secret file for Martim's deployment ([ADR-004](ADR-004-deployment-contract.md)), only if the live system uses Google.

## Record

2026-12-20 — drafted by Afonso (P3) for US-13 ([#64](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/64)), AI-assisted. Google's documentation was read on 2026-12-20 through a summarising tool that quotes at most 125 characters per passage (E91–E95). One page was not available (the "events and calendars" concepts page answered `404`). Nothing was run against Google. Review pending.

2026-12-28 — section 8 rewritten with the results against the Google test calendar, and the points they settle updated in sections 1, 2, 5 and 6 (Afonso, AI-assisted). Review pending.
