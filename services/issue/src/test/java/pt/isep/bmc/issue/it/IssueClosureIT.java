package pt.isep.bmc.issue.it;

import static org.assertj.core.api.Assertions.assertThat;
import static pt.isep.bmc.issue.support.Fixtures.ADMIN_A;
import static pt.isep.bmc.issue.support.Fixtures.ADMIN_B;
import static pt.isep.bmc.issue.support.Fixtures.AREA_A_GARAGE;
import static pt.isep.bmc.issue.support.Fixtures.BUILDING_A;
import static pt.isep.bmc.issue.support.Fixtures.CONTRACTOR;
import static pt.isep.bmc.issue.support.Fixtures.RESIDENT_A1;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import pt.isep.bmc.issue.adapters.in.messaging.DispatchEvents;
import pt.isep.bmc.issue.application.command.DispatchEventResult;
import pt.isep.bmc.issue.application.port.in.ApplyDispatchEventUseCase;
import pt.isep.bmc.issue.support.Api.Response;
import pt.isep.bmc.issue.support.IntegrationTestSupport;
import tools.jackson.databind.json.JsonMapper;

/**
 * US-09-02 on real MySQL, over REST: resolving (validated or manual),
 * cancelling and reopening an issue, by its building's administrators only,
 * from the version they saw, once per idempotency key, with the history,
 * the reasons kept for administrators, and the events Dispatch acts on. Late
 * Dispatch events never move a closed issue, and a reopened one can take a new
 * intervention.
 */
class IssueClosureIT extends IntegrationTestSupport {

    static final JsonMapper JSON = JsonMapper.builder().build();
    static final String REASON = "The resident confirmed by phone that the door closes now.";

    @Autowired
    ApplyDispatchEventUseCase dispatch;

    String triagedIssue() {
        String issueId = submitIssue(RESIDENT_A1, BUILDING_A, AREA_A_GARAGE);
        assertThat(triage(ADMIN_A, issueId, 1, "plumbing", "high", "Checked the photos.").status()).isEqualTo(200);
        return issueId;
    }

    DispatchEventResult send(String type, String issueId, String intervention, long version, String state,
                             String extra) {
        String message = """
                {"specversion": "1.0", "id": "%s", "type": "%s", "source": "dispatch", "subject": "%s",
                 "time": "2026-11-28T10:00:00Z", "datacontenttype": "application/json", "schemaversion": 1,
                 "aggregateversion": %d, "buildingid": "%s", "correlationid": "corr-closure-it",
                 "data": {"issueId": "%s", "interventionState": "%s"%s}}
                """.formatted(UUID.randomUUID(), type, intervention, version, BUILDING_A, issueId, state, extra);
        return dispatch.apply(DispatchEvents.parse(JSON.readTree(message)));
    }

    String approved(String issueId) {
        String intervention = UUID.randomUUID().toString();
        assertThat(send("InterventionApproved", issueId, intervention, 2, "sent",
                ", \"contractorUserId\": \"" + CONTRACTOR + "\", \"approvedProposalVersion\": 1"))
                .isEqualTo(DispatchEventResult.APPLIED);
        return intervention;
    }

    /** An issue whose contractor reported the work done: {@code awaiting_validation}, version 6. */
    String[] awaitingValidation() {
        String issueId = triagedIssue();
        String intervention = approved(issueId);
        send("BookingConfirmed", issueId, intervention, 3, "booked",
                ", \"window\": {\"start\": \"2026-12-02T09:00:00Z\", \"end\": \"2026-12-02T12:00:00Z\"},"
                        + " \"source\": \"calendar\"");
        send("InterventionStarted", issueId, intervention, 4, "in_progress", "");
        send("CompletionReported", issueId, intervention, 5, "completion_reported", "");
        assertThat(issue(issueId)).containsEntry("state", "awaiting_validation").containsEntry("version", 6);
        return new String[] {issueId, intervention};
    }

    Response post(String sub, String issueId, String action, String ifMatch, String key, Map<String, Object> body) {
        Map<String, String> headers = new HashMap<>();
        if (ifMatch != null) {
            headers.put("If-Match", ifMatch);
        }
        headers.put("Idempotency-Key", key);
        return api.postWithHeaders("/issues/" + issueId + "/" + action, tokens.token(sub), headers, body);
    }

    Response close(String sub, String issueId, long version, String kind, String reason) {
        Map<String, Object> body = new HashMap<>();
        body.put("kind", kind);
        body.put("reason", reason);
        return post(sub, issueId, "closure", "\"" + version + "\"", UUID.randomUUID().toString(), body);
    }

    Response cancel(String sub, String issueId, long version, String reason) {
        Map<String, Object> body = new HashMap<>();
        body.put("reason", reason);
        return post(sub, issueId, "cancellation", "\"" + version + "\"", UUID.randomUUID().toString(), body);
    }

    Response reopen(String sub, String issueId, long version, String code, String reason) {
        Map<String, Object> body = new HashMap<>();
        body.put("reasonCode", code);
        body.put("reason", reason);
        return post(sub, issueId, "reopening", "\"" + version + "\"", UUID.randomUUID().toString(), body);
    }

    Map<String, Object> issue(String issueId) {
        return api.get("/issues/" + issueId, tokens.token(ADMIN_A)).json();
    }

    @SuppressWarnings("unchecked")
    List<Map<String, Object>> history(String issueId, String sub) {
        return (List<Map<String, Object>>) api.get("/issues/" + issueId + "/history", tokens.token(sub)).json()
                .get("items");
    }

    @SuppressWarnings("unchecked")
    Map<String, Object> lastEvent(String issueId, String type) {
        String payload = jdbc.sql("""
                        SELECT payload FROM outbox WHERE aggregate_id = :id AND event_type = :type
                         ORDER BY aggregate_version DESC LIMIT 1
                        """)
                .param("id", issueId).param("type", type).query(String.class).single();
        return (Map<String, Object>) JSON.readValue(payload, Map.class).get("data");
    }

    String interventionState(String intervention) {
        return jdbc.sql("SELECT state FROM issue_interventions WHERE intervention_id = :id").param("id", intervention)
                .query(String.class).single();
    }

    @Test
    void anAdministratorValidatesTheReportedWorkAndDispatchIsToldInTheSameTransaction() {
        String[] work = awaitingValidation();
        String issueId = work[0];

        Response closed = close(ADMIN_A, issueId, 6, "validated", null);

        assertThat(closed.status()).isEqualTo(200);
        assertThat(closed.raw().headers().firstValue("ETag")).contains("\"7\"");
        assertThat(closed.json()).containsEntry("issueId", issueId).containsEntry("state", "resolved")
                .containsEntry("version", 7).containsEntry("kind", "validated");
        assertThat(issue(issueId)).containsEntry("state", "resolved").containsEntry("version", 7);
        assertThat(lastEvent(issueId, "IssueResolved")).isEqualTo(Map.of("issueId", issueId,
                "resolutionKind", "validated", "activeInterventionId", work[1]));
        assertThat(lastEvent(issueId, "IssueStateChanged")).containsEntry("state", "resolved")
                .containsEntry("dispatchable", false);
        // Dispatch closes a reported intervention without an event; Issue's copy has already followed.
        assertThat(interventionState(work[1])).isEqualTo("closed");
        assertThat(history(issueId, ADMIN_A).getLast()).containsEntry("type", "issue_resolved")
                .containsEntry("visibility", "public").containsEntry("code", "validated")
                .containsEntry("actorRole", "administrator");
        // The reporter is told (US-10-03); the administrator who closed it is not.
        assertThat(lastEvent(issueId, "NotificationRequested")).containsEntry("templateKey", "issue.resolved")
                .containsEntry("recipientUserIds", List.of(RESIDENT_A1))
                .containsEntry("params", Map.of("issueId", issueId, "resolutionKind", "validated"));
    }

    @Test
    void validationBeforeTheCompletionReportIsAConflictButAJustifiedManualClosureIsNot() {
        String issueId = triagedIssue();
        String intervention = approved(issueId);

        Response early = close(ADMIN_A, issueId, 3, "validated", null);
        assertThat(early.status()).isEqualTo(409);
        assertThat(early.json()).containsEntry("code", "INVALID_TRANSITION").containsEntry("currentState",
                "in_coordination");

        Response manual = close(ADMIN_A, issueId, 3, "manual", REASON);
        assertThat(manual.status()).isEqualTo(200);
        assertThat(manual.json()).containsEntry("state", "resolved").containsEntry("kind", "manual");
        // Dispatch cancels the request it still has (US-09-01) and says so in its own events.
        assertThat(lastEvent(issueId, "IssueResolved")).containsEntry("resolutionKind", "manual")
                .containsEntry("activeInterventionId", intervention);
        assertThat(interventionState(intervention)).isEqualTo("sent");
        // The justification is for administrators; residents see that it closed, not why.
        assertThat(history(issueId, ADMIN_A).getLast()).containsEntry("reason", REASON);
        assertThat(history(issueId, RESIDENT_A1).getLast()).containsEntry("type", "issue_resolved")
                .containsEntry("reason", null).containsEntry("code", null);
    }

    @Test
    void aLateDispatchEventNeverMovesAClosedIssueAndReopeningWaitsForTheCancellation() {
        String issueId = triagedIssue();
        String intervention = approved(issueId);
        send("BookingConfirmed", issueId, intervention, 3, "booked",
                ", \"window\": {\"start\": \"2026-12-02T09:00:00Z\", \"end\": \"2026-12-02T12:00:00Z\"},"
                        + " \"source\": \"calendar\"");
        assertThat(close(ADMIN_A, issueId, 4, "manual", REASON).status()).isEqualTo(200);

        // Dispatch starts cancelling the booking: the issue stays resolved, history only.
        assertThat(send("InterventionCancellationPending", issueId, intervention, 4, "cancellation_pending",
                ", \"reasonCode\": \"issue_resolved\"")).isEqualTo(DispatchEventResult.HISTORY_ONLY);
        assertThat(issue(issueId)).containsEntry("state", "resolved").containsEntry("version", 5);

        Response tooSoon = reopen(ADMIN_A, issueId, 5, "problem_returned", "Water again on Monday.");
        assertThat(tooSoon.status()).isEqualTo(409);
        assertThat(tooSoon.json()).containsEntry("code", "INTERVENTION_ENDING");

        send("InterventionCancelled", issueId, intervention, 5, "cancelled", ", \"reasonCode\": \"issue_resolved\"");
        assertThat(issue(issueId)).containsEntry("state", "resolved");
        Response reopened = reopen(ADMIN_A, issueId, 5, "problem_returned", "Water again on Monday.");
        assertThat(reopened.status()).isEqualTo(200);
        assertThat(reopened.json()).containsEntry("state", "in_triage").containsEntry("version", 6)
                .containsEntry("reasonCode", "problem_returned");
        assertThat(lastEvent(issueId, "IssueReopened")).isEqualTo(Map.of("issueId", issueId,
                "reasonCode", "problem_returned"));
        assertThat(lastEvent(issueId, "NotificationRequested")).containsEntry("templateKey", "issue.reopened")
                .containsEntry("params", Map.of("issueId", issueId, "reasonCode", "problem_returned"));
    }

    @Test
    void aCompletionReportArrivingAfterAManualClosureEndsTheInterventionAndTheIssueCanBeReopened() {
        String issueId = triagedIssue();
        String intervention = approved(issueId);
        send("BookingConfirmed", issueId, intervention, 3, "booked",
                ", \"window\": {\"start\": \"2026-12-02T09:00:00Z\", \"end\": \"2026-12-02T12:00:00Z\"},"
                        + " \"source\": \"calendar\"");
        send("InterventionStarted", issueId, intervention, 4, "in_progress", "");
        // The contractor reports the work done in Dispatch while the administrator closes the issue by hand.
        assertThat(close(ADMIN_A, issueId, 5, "manual", REASON).status()).isEqualTo(200);
        assertThat(lastEvent(issueId, "IssueResolved")).containsEntry("activeInterventionId", intervention);
        assertThat(interventionState(intervention)).isEqualTo("in_progress");

        // Dispatch closes the reported intervention with no event; its report arrives late.
        assertThat(send("CompletionReported", issueId, intervention, 5, "completion_reported", ""))
                .isEqualTo(DispatchEventResult.HISTORY_ONLY);
        assertThat(interventionState(intervention)).isEqualTo("closed");
        assertThat(issue(issueId)).containsEntry("state", "resolved").containsEntry("version", 6);

        Response reopened = reopen(ADMIN_A, issueId, 6, "problem_returned", "Water again on Monday.");
        assertThat(reopened.status()).isEqualTo(200);
        assertThat(reopened.json()).containsEntry("state", "in_triage").containsEntry("version", 7);
    }

    @Test
    void aReopenedIssueIsTriagedAgainAndTakesANewIntervention() {
        String[] work = awaitingValidation();
        String issueId = work[0];
        assertThat(close(ADMIN_A, issueId, 6, "validated", null).status()).isEqualTo(200);
        assertThat(reopen(ADMIN_A, issueId, 7, "work_incomplete", "The door still sticks.").status()).isEqualTo(200);
        assertThat(triage(ADMIN_A, issueId, 8, "plumbing", "critical", "Second visit needed.").status())
                .isEqualTo(200);

        String second = UUID.randomUUID().toString();
        // The first intervention ended with the issue, so this one is not kept waiting (RETRY_LATER).
        assertThat(send("InterventionApproved", issueId, second, 2, "sent",
                ", \"contractorUserId\": \"" + CONTRACTOR + "\", \"approvedProposalVersion\": 1"))
                .isEqualTo(DispatchEventResult.APPLIED);
        assertThat(issue(issueId)).containsEntry("state", "in_coordination");
        assertThat(history(issueId, ADMIN_A)).extracting(entry -> entry.get("type")).containsSubsequence(
                "completion_reported", "issue_resolved", "issue_reopened", "triage_decided", "intervention_approved");
    }

    @Test
    void aCancelledIssueIsFinal() {
        String issueId = triagedIssue();

        Response cancelled = cancel(ADMIN_A, issueId, 2, "Duplicate of the report about the same door.");
        assertThat(cancelled.status()).isEqualTo(200);
        assertThat(cancelled.json()).containsEntry("state", "cancelled").containsEntry("kind", null);
        assertThat(lastEvent(issueId, "IssueCancelled")).isEqualTo(Map.of("issueId", issueId));
        assertThat(lastEvent(issueId, "NotificationRequested")).containsEntry("templateKey", "issue.cancelled")
                .containsEntry("recipientUserIds", List.of(RESIDENT_A1))
                .containsEntry("params", Map.of("issueId", issueId));

        Response reopened = reopen(ADMIN_A, issueId, 3, "closed_by_mistake", REASON);
        assertThat(reopened.status()).isEqualTo(409);
        assertThat(reopened.json()).containsEntry("code", "INVALID_TRANSITION").containsEntry("currentState",
                "cancelled");
        assertThat(close(ADMIN_A, issueId, 3, "manual", REASON).status()).isEqualTo(409);
        assertThat(cancel(ADMIN_A, issueId, 3, REASON).status()).isEqualTo(409);
    }

    @Test
    void onlyTheBuildingsAdministratorsActAndNobodyElseLearnsAnything() {
        String issueId = triagedIssue();

        assertThat(close(RESIDENT_A1, issueId, 2, "manual", REASON).status()).isEqualTo(403);
        assertThat(cancel(RESIDENT_A1, issueId, 2, REASON).status()).isEqualTo(403);
        assertThat(close(ADMIN_B, issueId, 2, "manual", REASON).status()).isEqualTo(404);
        assertThat(close(CONTRACTOR, issueId, 2, "manual", REASON).status()).isEqualTo(404);
        assertThat(close(ADMIN_A, UUID.randomUUID().toString(), 2, "manual", REASON).status()).isEqualTo(404);
        assertThat(count("closure_decisions")).isZero();
        assertThat(issue(issueId)).containsEntry("state", "triaged").containsEntry("version", 2);
    }

    @Test
    void invalidFieldsAStaleVersionAndMissingHeadersChangeNothing() {
        String issueId = triagedIssue();

        Response invalid = close(ADMIN_A, issueId, 2, "automatic", "");
        assertThat(invalid.status()).isEqualTo(400);
        assertThat(invalid.json().get("errors")).isEqualTo(List.of(Map.of("field", "kind", "reason", "invalid"),
                Map.of("field", "reason", "reason", "required")));
        Response stale = cancel(ADMIN_A, issueId, 1, REASON);
        assertThat(stale.status()).isEqualTo(409);
        assertThat(stale.json()).containsEntry("code", "VERSION_CONFLICT").containsEntry("currentVersion", 2);
        Map<String, Object> body = Map.of("kind", "manual", "reason", REASON);
        assertThat(post(ADMIN_A, issueId, "closure", null, UUID.randomUUID().toString(), body).status())
                .isEqualTo(400);
        assertThat(api.postWithHeaders("/issues/" + issueId + "/closure", tokens.token(ADMIN_A),
                Map.of("If-Match", "\"2\""), body).status()).isEqualTo(400);
        assertThat(count("closure_decisions")).isZero();
        assertThat(issue(issueId)).containsEntry("state", "triaged");
    }

    @Test
    void aRetryWithTheSameKeyIsReplayedAndConcurrentClosuresFromOneVersionCloseOnce() throws Exception {
        String issueId = triagedIssue();
        String key = UUID.randomUUID().toString();
        Map<String, Object> body = Map.of("kind", "manual", "reason", REASON);

        Response first = post(ADMIN_A, issueId, "closure", "\"2\"", key, body);
        Response again = post(ADMIN_A, issueId, "closure", "\"2\"", key, body);
        assertThat(again.status()).isEqualTo(200);
        assertThat(again.json()).isEqualTo(first.json());
        assertThat(count("closure_decisions")).isEqualTo(1);

        String other = triagedIssue();
        List<Integer> statuses = runTogether(List.of(
                () -> close(ADMIN_A, other, 2, "manual", REASON).status(),
                () -> cancel(ADMIN_A, other, 2, REASON).status()));
        assertThat(statuses).containsExactlyInAnyOrder(200, 409);
        assertThat(jdbc.sql("SELECT COUNT(*) FROM closure_decisions WHERE issue_id = :id").param("id", other)
                .query(Long.class).single()).isEqualTo(1);
    }

    private static <T> List<T> runTogether(List<Callable<T>> calls) throws Exception {
        CountDownLatch start = new CountDownLatch(1);
        List<Future<T>> futures = new java.util.ArrayList<>();
        try (ExecutorService pool = Executors.newFixedThreadPool(calls.size())) {
            for (Callable<T> call : calls) {
                futures.add(pool.submit(() -> {
                    start.await();
                    return call.call();
                }));
            }
            start.countDown();
            List<T> results = new java.util.ArrayList<>();
            for (Future<T> future : futures) {
                results.add(future.get());
            }
            return results;
        }
    }
}
