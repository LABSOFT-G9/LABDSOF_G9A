# [US-13] Integrate a real calendar

## Planning

- Epic: [EP-03 — Intervention and closure](../epics/EP-03-intervention-and-closure.md).
- Priority: Could; select only if useful provider access and sprint capacity are available.
- Estimate: 8 story points — one provider adapter, credentials/permissions, contract mapping and integration/failure tests.
- Sprint: S3, if selected.
- Dependencies: [US-08](US-08-confirm-booking-and-handle-failures.md), Google Calendar adapter contract and an authorised test calendar.

## Story

As an **administrator**, I want to **use an operational calendar through the existing adapter**, so that **confirmed interventions can be recorded in that calendar**.

## Scope

Add Google Calendar behind US-08's calendar contract and verify its behaviour against the simulator. Use a dedicated test account/calendar and document configuration and recovery.

This story does not cover account provisioning, multiple providers, two-way editing or a new rescheduling workflow. The simulator remains the initial and reproducible integration.


## Acceptance criteria

- [ ] Record why the real integration is selected, the provider and the authorised test calendar. Map its create, query and cancellation operations to US-08's contract and document any limitations before enabling it.
- [ ] Keep credentials outside Git and logs. Document the minimum permissions, secure configuration, renewal/revocation and removal of test access.
- [ ] Create a booking only for an approved and accepted intervention. Save and validate the provider reference and window, and send only the necessary context without private report text or resident identifiers.
- [ ] Preserve US-08's pending, manual, uncertain and failure behaviour for expired/revoked access, rate limits, unavailable service, timeouts, conflicts and invalid replies. Manual confirmation must never appear as provider synchronisation.
- [ ] Reconcile uncertain creation/cancellation outcomes before sending again. Use a stable external correlation/idempotency mechanism; if the provider cannot safely establish the outcome, keep it uncertain for review rather than risking a duplicate.
- [ ] Test repeated requests, a timeout after creation, late confirmation, manual action and cancellation. Reuse US-08's contract scenarios and provide provider-specific evidence without duplicating the core workflow implementation.
- [ ] Check backend permissions and configuration access. A user cannot choose another building's calendar or use the adapter to read unrelated events.
- [ ] Keep the simulator available for repeatable tests. Document how to disable the provider safely, retaining existing booking references and reconciliation needs; switching configuration must not recreate bookings. If access or capacity is insufficient, record deferral without claiming real synchronisation.

## Verification and risks

Run the shared contract checks with the simulator and an authorised provider test calendar. Record which failures were exercised against the provider and which required controlled simulation. Remove test bookings and revoke temporary access after verification.

The main risks are credential exposure, limited provider permissions and duplicate or orphaned events. Document provider-specific gaps instead of treating simulator results as proof of live behaviour.

References: RF-08, P6, J2–J3 and NFR-01/02/04/06/09/11. Assignment: 6.5–6.8.

## Deferral record (2026-12-28)

**Status:** Agreed. Proposed by Afonso (owner of US-13), AI-assisted, on 2026-12-28; confirmed by Ricardo (Tech Lead) on 2026-12-29 ([review](https://github.com/LABSOFT-G9/LABDSOF_G9A/pull/238#pullrequestreview-6543037430)) and, for the deployment, by Martim on 2026-12-31 ([comment](https://github.com/LABSOFT-G9/LABDSOF_G9A/pull/238#issuecomment-8261514646)).

**Decision.** Defer enabling Google Calendar in the deployed environments. The simulator stays the calendar of dev, of the demonstrations and of the release. The Google adapter stays in Dispatch, switched off (`CALENDAR_PROVIDER=simulator` is the default). **No deployed environment synchronises with a real calendar, and none may be presented as doing so.**

**What is not deferred.** The adapter is built and was tested against a real Google test calendar on 2026-12-28 ([results](../../adr/US-13-google-calendar-mapping.md#8-verification-against-the-test-calendar)). Access to Google is therefore not the reason for the deferral.

**Reasons:**
- **Deployment is not prepared.** `compose.yaml` neither defines the `egress` network that [ADR-004](../../adr/ADR-004-deployment-contract.md) requires for Dispatch, nor mounts the key as a secret file, nor passes the `CALENDAR_*` settings.
- **Little time is left.** Sprint C ends on 2027-01-03, and on 2026-12-28 the pull requests with the mapping, the adapter and the provider column (#228, #229, #230) still had no review.
- **Low cost of waiting.** This is a Could story. The core cycle does not need it ([EP-03](../epics/EP-03-intervention-and-closure.md)), and the failure demonstrations need the simulator, because Google's failures cannot be forced.

**Acceptance criteria on 2026-12-28** (review and merge state updated on 2027-01-02):

| # | Criterion, in short | State |
|---|---|---|
| 1 | Reason, provider, test calendar and mapping recorded | Written; mapping reviewed and merged on 2026-12-31 (#228) |
| 2 | Credentials outside Git and logs; permissions, renewal, removal documented | Documented. The test access was removed on 2026-12-28: the calendar's share and the key |
| 3 | Booking only when approved and accepted; reference and window checked; minimal context | Built and tested; the event contents were also accepted by Google |
| 4 | US-08's failure behaviour preserved | Tested with the local stand-in. Removed access and a deleted key also tested against Google. Rate limits and outages cannot be forced there |
| 5 | Reconcile before re-sending; stable ID | Tested, also against Google |
| 6 | Repeats, timeout after creation, late confirmation, manual action, cancellation | Tested with the local stand-in; repeats, a lost answer and cancellation also against Google |
| 7 | No other calendar, no unrelated events | The calendar comes from configuration only, and lookups are by the booking's own ID |
| 8 | Simulator kept; safe switching; deferral recorded | Simulator is the default; switching never recreates a booking (tested); this record |

**To enable it later:**
1. Merge #230. The mapping (#228) and the adapter (#229) were merged on 2026-12-31.
2. Show in the API whether a booking's calendar is the active one, or refuse a check on demand when it is not ([mapping, section 7](../../adr/US-13-google-calendar-mapping.md#7-switching-provider)).
3. Add the `egress` network and the secret file to the deployment, and set the three `CALENDAR_*` values on the host.
4. Create a calendar and a key for that environment. Do not reuse the test ones.
5. Set `CALENDAR_PROVIDER=google`, restart Dispatch, and check one booking and its cancellation from end to end. Earlier bookings stay with the simulator ([Dispatch README](../../../services/dispatch/README.md)).

**Test access:** removed on 2026-12-28. The calendar's share was taken away and then the key deleted, and the adapter was checked against Google after each step (checks 11 and 12). Running the live tests again needs a new key and share.

**Revisit:** when the deployment work above has an owner and capacity, or at the end of Sprint C.

## Ready / Done

The provider-neutral [CalendarPort proposal](../../adr/ADR-006-calendar-simulator.md) exists; review Google-specific request/outcome mappings, authentication and failure examples before Ready; they are proposed in the [US-13 mapping](../../adr/US-13-google-calendar-mapping.md) (2026-12-20). The Calendar API, service-account credentials and shared test calendar for the live tests were supplied outside Git on 2026-12-28. Enabling the provider is deferred (record above).

- [ ] Ready: estimate recorded, blocking decisions resolved and [DoR](../../governance/definition-of-ready.md) reviewed by the team.
- [ ] Done: acceptance criteria met, changes reviewed, PR and contract/provider checks.
