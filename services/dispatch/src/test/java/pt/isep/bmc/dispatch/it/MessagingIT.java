package pt.isep.bmc.dispatch.it;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.awaitility.Awaitility.await;
import static pt.isep.bmc.dispatch.support.Fixtures.ADMIN_A;
import static pt.isep.bmc.dispatch.support.Fixtures.BUILDING_A;
import static pt.isep.bmc.dispatch.support.Fixtures.PLUMBING_CO;

import java.time.Duration;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import pt.isep.bmc.dispatch.support.IntegrationTestSupport;
import pt.isep.bmc.dispatch.support.TestBroker;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * EN-02-02 (#78) with the deployment's broker (infra/rabbitmq) and Dispatch as
 * its own restricted broker user: Issue's events on {@code dispatch.inbox}
 * reach the projections once each, one Dispatch cannot read goes to the
 * dead-letter queue, and Dispatch's outbox reaches {@code issue.inbox}.
 * Issue's closures end the intervention they are about, once (US-09-01).
 */
class MessagingIT extends IntegrationTestSupport {

    static final JsonMapper JSON = JsonMapper.builder().build();
    static final Duration WAIT = Duration.ofSeconds(30);

    @DynamicPropertySource
    static void broker(DynamicPropertyRegistry registry) {
        registry.add("spring.rabbitmq.host", TestBroker::host);
        registry.add("spring.rabbitmq.port", TestBroker::port);
        registry.add("spring.rabbitmq.username", () -> "dispatch");
        registry.add("spring.rabbitmq.password", () -> TestBroker.PASSWORDS.get("dispatch"));
        // Over src/test/resources/application.properties, which turns messaging off for the other tests.
        registry.add("bmc.messaging.outbox.enabled", () -> "true");
        registry.add("bmc.messaging.inbox.enabled", () -> "true");
        registry.add("bmc.messaging.outbox.poll-interval", () -> "100ms");
        registry.add("bmc.messaging.inbox.retry-delay", () -> "50ms");
    }

    @BeforeEach
    void purge() {
        TestBroker.purge("issue.inbox", "dispatch.inbox", "dispatch.inbox.dlq");
    }

    static String issueEvent(String eventId, String type, String subject, long version, String data) {
        return """
                {"specversion": "1.0", "id": "%s", "type": "%s", "source": "issue", "subject": "%s",
                 "time": "2026-11-30T10:00:00Z", "datacontenttype": "application/json", "schemaversion": 1,
                 "aggregateversion": %d, "buildingid": "%s", "correlationid": "corr-issue-it", "data": %s}
                """.formatted(eventId, type, subject, version, BUILDING_A, data);
    }

    static String stateChanged(String issueId, String state, long version) {
        return issueEvent(UUID.randomUUID().toString(), "IssueStateChanged", issueId, version, """
                {"issueId": "%s", "buildingId": "%s", "state": "%s", "version": %d, "dispatchable": true,
                 "category": "plumbing", "urgency": "high", "areaLabel": "Garage level -1"}
                """.formatted(issueId, BUILDING_A, state, version));
    }

    /** {@code IssueResolved} as Issue's outbox writes it (US-09-02); {@code version} is the closure's. */
    static String resolved(String eventId, String issueId, long version) {
        return issueEvent(eventId, "IssueResolved", issueId, version,
                "{\"issueId\": \"%s\", \"resolutionKind\": \"manual\"}".formatted(issueId));
    }

    String issueOf(String interventionId) {
        return jdbc.sql("SELECT issue_id FROM interventions WHERE id = :id").param("id", interventionId)
                .query(String.class).single();
    }

    String interventionState(String interventionId) {
        return jdbc.sql("SELECT state FROM interventions WHERE id = :id").param("id", interventionId)
                .query(String.class).single();
    }

    void awaitProcessed(String eventId) {
        await().atMost(WAIT).untilAsserted(() -> assertThat(jdbc.sql(
                "SELECT COUNT(*) FROM processed_events WHERE event_id = :id").param("id", eventId)
                .query(Long.class).single()).isEqualTo(1));
    }

    String projectedState(String issueId) {
        return jdbc.sql("SELECT state FROM issue_projection WHERE issue_id = :id").param("id", issueId)
                .query(String.class).optional().orElse(null);
    }

    static JsonNode next(String queue) {
        String[] body = new String[1];
        await().atMost(WAIT).until(() -> (body[0] = TestBroker.take(queue)) != null);
        return JSON.readTree(body[0]);
    }

    @Test
    void issuesEventsReachTheProjectionsOnceEachAndAnOlderVersionChangesNothing() {
        String issueId = UUID.randomUUID().toString();
        String granted = UUID.randomUUID().toString();
        String membership = UUID.randomUUID().toString();
        String member = UUID.randomUUID().toString();
        String grant = issueEvent(granted, "MembershipGranted", membership, 1, """
                {"membershipId": "%s", "userId": "%s", "buildingId": "%s", "role": "administrator", "version": 1}
                """.formatted(membership, member, BUILDING_A));

        TestBroker.publish("issue", "issue.MembershipGranted", grant);
        TestBroker.publish("issue", "issue.MembershipGranted", grant);
        TestBroker.publish("issue", "issue.IssueStateChanged", stateChanged(issueId, "triaged", 3));
        TestBroker.publish("issue", "issue.IssueStateChanged", stateChanged(issueId, "received", 2));

        await().atMost(WAIT).untilAsserted(() -> {
            assertThat(projectedState(issueId)).isEqualTo("triaged");
            assertThat(TestBroker.depth("dispatch.inbox")).isZero();
        });
        assertThat(jdbc.sql("SELECT COUNT(*) FROM membership_projection WHERE membership_id = :id")
                .param("id", membership).query(Long.class).single()).isEqualTo(1);
        assertThat(jdbc.sql("SELECT COUNT(*) FROM processed_events WHERE event_id = :id").param("id", granted)
                .query(Long.class).single()).isEqualTo(1);
        assertThat(count("processed_events")).isEqualTo(3);
        assertThat(TestBroker.depth("dispatch.inbox.dlq")).isZero();
    }

    @Test
    void anIssueEventDispatchCannotReadGoesToTheDeadLetterQueue() {
        TestBroker.publish("issue", "issue.IssueStateChanged", issueEvent(UUID.randomUUID().toString(),
                "IssueStateChanged", UUID.randomUUID().toString(), 1, "{\"state\": \"triaged\"}"));

        JsonNode dead = next("dispatch.inbox.dlq");
        assertThat(dead.get("type").asString()).isEqualTo("IssueStateChanged");
        assertThat(count("issue_projection")).isZero();
        assertThat(count("processed_events")).isZero();
    }

    @Test
    void anApprovedRequestReachesIssueAsDispatchsOwnEvent() {
        String interventionId = sentIntervention();

        JsonNode approved = next("issue.inbox");
        assertThat(approved.get("type").asString()).isEqualTo("InterventionApproved");
        assertThat(approved.get("source").asString()).isEqualTo("dispatch");
        assertThat(approved.get("subject").asString()).isEqualTo(interventionId);
        await().atMost(WAIT).untilAsserted(() -> assertThat(jdbc.sql(
                "SELECT status FROM outbox WHERE event_type = 'InterventionApproved'").query(String.class).single())
                .isEqualTo("sent"));

        // US-10-03: the contractor's notification reaches Notification's queue, not Issue's.
        JsonNode notification = next("notification.inbox");
        assertThat(notification.get("type").asString()).isEqualTo("NotificationRequested");
        assertThat(notification.get("source").asString()).isEqualTo("dispatch");
        assertThat(notification.at("/data/templateKey").asString()).isEqualTo("contractor.request_sent");
        await().atMost(WAIT).untilAsserted(() -> assertThat(jdbc.sql(
                "SELECT status FROM outbox WHERE event_type = 'NotificationRequested'").query(String.class).single())
                .isEqualTo("sent"));
    }

    @Test
    void aManualClosureCancelsTheRequestOnceAndIssueIsTold() {
        String interventionId = sentIntervention();
        String issueId = issueOf(interventionId);
        assertThat(next("issue.inbox").get("type").asString()).isEqualTo("InterventionApproved");
        String closure = resolved(UUID.randomUUID().toString(), issueId, 5);

        TestBroker.publish("issue", "issue.IssueResolved", closure);
        TestBroker.publish("issue", "issue.IssueResolved", closure);

        JsonNode cancelled = next("issue.inbox");
        assertThat(cancelled.get("type").asString()).isEqualTo("InterventionCancelled");
        assertThat(cancelled.get("subject").asString()).isEqualTo(interventionId);
        assertThat(cancelled.get("correlationid").asString()).isEqualTo("corr-issue-it");
        assertThat(cancelled.at("/data/reasonCode").asString()).isEqualTo("issue_resolved");
        assertThat(interventionState(interventionId)).isEqualTo("cancelled");
        await().atMost(WAIT).untilAsserted(() -> assertThat(TestBroker.depth("dispatch.inbox")).isZero());
        assertThat(jdbc.sql("SELECT COUNT(*) FROM outbox WHERE event_type = 'InterventionCancelled'")
                .query(Long.class).single()).isEqualTo(1);
        assertThat(TestBroker.depth("dispatch.inbox.dlq")).isZero();
    }

    @Test
    void aClosureFromBeforeAReopeningThatArrivesLateLeavesTheNewInterventionAlone() {
        // The issue was triaged (3), closed (4), reopened (5) and triaged again (6). The closure was dead-lettered,
        // and is replayed only after the reopened issue got a new intervention.
        String issueId = UUID.randomUUID().toString();
        String triagedAgain = stateChanged(issueId, "triaged", 6);
        TestBroker.publish("issue", "issue.IssueStateChanged", triagedAgain);
        await().atMost(WAIT).untilAsserted(() -> assertThat(projectedState(issueId)).isEqualTo("triaged"));
        String interventionId = (String) draft(ADMIN_A, issueId, PLUMBING_CO).json().get("interventionId");
        assertThat(approve(ADMIN_A, interventionId, 1, 1).status()).isEqualTo(200);

        String late = UUID.randomUUID().toString();
        TestBroker.publish("issue", "issue.IssueResolved", resolved(late, issueId, 4));
        awaitProcessed(late);
        assertThat(interventionState(interventionId)).isEqualTo("sent");

        String current = UUID.randomUUID().toString();
        TestBroker.publish("issue", "issue.IssueResolved", resolved(current, issueId, 8));
        awaitProcessed(current);
        assertThat(interventionState(interventionId)).isEqualTo("cancelled");
        assertThat(TestBroker.depth("dispatch.inbox.dlq")).isZero();
    }

    @Test
    void dispatchCanPublishOnlyUnderItsOwnPrefix() {
        assertThatThrownBy(() -> TestBroker.publish("dispatch", "issue.IssueStateChanged",
                stateChanged(UUID.randomUUID().toString(), "triaged", 1)))
                .hasStackTraceContaining("ACCESS_REFUSED");
    }
}
