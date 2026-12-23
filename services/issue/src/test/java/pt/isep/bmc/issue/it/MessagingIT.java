package pt.isep.bmc.issue.it;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.awaitility.Awaitility.await;
import static pt.isep.bmc.issue.support.Fixtures.ADMIN_A;
import static pt.isep.bmc.issue.support.Fixtures.AREA_A_GARAGE;
import static pt.isep.bmc.issue.support.Fixtures.BUILDING_A;
import static pt.isep.bmc.issue.support.Fixtures.RESIDENT_A1;

import java.time.Duration;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.env.Environment;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import pt.isep.bmc.issue.support.Api;
import pt.isep.bmc.issue.support.IntegrationTestSupport;
import pt.isep.bmc.issue.support.TestBroker;
import pt.isep.bmc.issue.support.TestDatabase;
import pt.isep.bmc.issue.support.TestTokens;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * EN-02-02 (#78) with the deployment's broker (infra/rabbitmq) and Issue as
 * its own restricted broker user: the outbox reaches the queues bound to its
 * events, and {@code issue.inbox} applies the AI's suggestions and Dispatch's
 * events once each, sends what it can never apply to the dead-letter queue,
 * and returns an event that must wait.
 *
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class MessagingIT {

    static final JsonMapper JSON = JsonMapper.builder().build();
    static final Duration WAIT = Duration.ofSeconds(30);
    static final String TEXT = "Water dripping from the ceiling light in the garage, level -1.";
    static final String CONTRACTOR = "0199f2a0-0000-7000-8000-000000000301";

    @Autowired
    Environment environment;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    javax.sql.DataSource dataSource;

    Api api;
    final TestTokens tokens = TestTokens.get();

    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) {
        IntegrationTestSupport.register(registry, TestDatabase.shared());
        registry.add("spring.rabbitmq.host", TestBroker::host);
        registry.add("spring.rabbitmq.port", TestBroker::port);
        registry.add("spring.rabbitmq.username", () -> "issue");
        registry.add("spring.rabbitmq.password", () -> TestBroker.PASSWORDS.get("issue"));
        // Over src/test/resources/application.properties, which turns messaging off for the other tests.
        registry.add("bmc.messaging.outbox.enabled", () -> "true");
        registry.add("bmc.messaging.inbox.enabled", () -> "true");
        registry.add("bmc.messaging.outbox.poll-interval", () -> "100ms");
        registry.add("bmc.messaging.inbox.retry-delay", () -> "50ms");
    }

    @BeforeEach
    void reset() throws Exception {
        IntegrationTestSupport.resetDatabase(jdbc, dataSource);
        TestBroker.purge("ai-triage.requests", "notification.inbox", "dispatch.inbox", "issue.inbox",
                "issue.inbox.dlq");
        api = new Api(environment.getRequiredProperty("local.server.port", Integer.class));
    }

    String submit() {
        Api.Response response = api.post("/reports", tokens.token(RESIDENT_A1), UUID.randomUUID().toString(),
                Map.of("buildingId", BUILDING_A, "areaId", AREA_A_GARAGE, "text", TEXT));
        assertThat(response.status()).isEqualTo(201);
        return (String) response.json().get("issueId");
    }

    String status(String eventType) {
        return jdbc.sql("SELECT status FROM outbox WHERE event_type = :type").param("type", eventType)
                .query(String.class).single();
    }

    List<String> statuses(String eventType) {
        return jdbc.sql("SELECT status FROM outbox WHERE event_type = :type").param("type", eventType)
                .query(String.class).list();
    }

    String issueState(String issueId) {
        return jdbc.sql("SELECT state FROM issues WHERE id = :id").param("id", issueId).query(String.class).single();
    }

    long count(String table) {
        return jdbc.sql("SELECT COUNT(*) FROM " + table).query(Long.class).single();
    }

    /** Takes the next message of {@code queue}, waiting for it. */
    static JsonNode next(String queue) {
        String[] body = new String[1];
        await().atMost(WAIT).until(() -> (body[0] = TestBroker.take(queue)) != null);
        return JSON.readTree(body[0]);
    }

    static String suggestion(String eventId, String issueId) {
        return """
                {"specversion": "1.0", "id": "%s", "type": "TriageSuggested", "source": "ai-triage",
                 "subject": "%s", "time": "2026-11-30T10:00:00Z", "datacontenttype": "application/json",
                 "schemaversion": 1, "aggregateversion": 1, "buildingid": "%s", "correlationid": "corr-ai-it",
                 "data": {"issueId": "%s", "issueVersion": 1, "category": "plumbing", "urgency": "high",
                          "rationale": "Water from a light fitting.", "needsReview": true, "origin": "ai",
                          "modelVersion": "model-x-1", "promptVersion": "triage-v1",
                          "outputSchemaVersion": "triage-output-v1"}}
                """.formatted(eventId, issueId, BUILDING_A, issueId);
    }

    static String dispatchEvent(String type, String intervention, long version, String issueId, String state,
                                String extra) {
        return """
                {"specversion": "1.0", "id": "%s", "type": "%s", "source": "dispatch", "subject": "%s",
                 "time": "2026-11-30T10:00:00Z", "datacontenttype": "application/json", "schemaversion": 1,
                 "aggregateversion": %d, "buildingid": "%s", "correlationid": "corr-dispatch-it",
                 "data": {"issueId": "%s", "interventionState": "%s"%s}}
                """.formatted(UUID.randomUUID(), type, intervention, version, BUILDING_A, issueId, state, extra);
    }

    static String approved(String intervention, String issueId) {
        return dispatchEvent("InterventionApproved", intervention, 2, issueId, "sent",
                ", \"contractorUserId\": \"" + CONTRACTOR + "\", \"approvedProposalVersion\": 1");
    }

    void triage(String issueId) {
        Map<String, String> headers = new HashMap<>();
        headers.put("If-Match", "\"1\"");
        headers.put("Idempotency-Key", UUID.randomUUID().toString());
        Api.Response response = api.postWithHeaders("/issues/" + issueId + "/triage", tokens.token(ADMIN_A),
                headers, Map.of("category", "plumbing", "urgency", "high", "reason", "Checked on site."));
        assertThat(response.status()).isEqualTo(200);
    }

    @Test
    void aReportsTriageRequestAndNotificationReachTheirQueuesAndAnEventNoQueueTakesStaysInTheOutbox() {
        String issueId = submit();

        JsonNode triageRequested = next("ai-triage.requests");
        assertThat(triageRequested.get("type").asString()).isEqualTo("TriageRequested");
        assertThat(triageRequested.get("source").asString()).isEqualTo("issue");
        assertThat(triageRequested.get("subject").asString()).isEqualTo(issueId);
        assertThat(triageRequested.at("/data/text").asString()).isEqualTo(TEXT);

        // The author's report.received and the administrator's issue.reported (US-10-03), for Notification only,
        // and without the report's text. Both share the report's time, so they may arrive in either order.
        List<JsonNode> notifications = List.of(next("notification.inbox"), next("notification.inbox"));
        assertThat(notifications).allSatisfy(notification -> {
            assertThat(notification.get("type").asString()).isEqualTo("NotificationRequested");
            assertThat(notification.get("source").asString()).isEqualTo("issue");
            assertThat(notification.toString()).doesNotContain(TEXT);
        });
        assertThat(notifications).extracting(n -> n.at("/data/templateKey").asString())
                .containsExactlyInAnyOrder("report.received", "issue.reported");

        await().atMost(WAIT).untilAsserted(() -> assertThat(status("TriageRequested")).isEqualTo("sent"));
        await().atMost(WAIT).untilAsserted(() -> assertThat(statuses("NotificationRequested")).containsOnly("sent"));
        // No queue is bound to it, so the publisher leaves it (bmc.messaging.outbox.not-published-types).
        assertThat(status("ReportSubmitted")).isEqualTo("pending");
        assertThat(TestBroker.depth("issue.inbox.dlq")).isZero();
    }

    @Test
    void theAisSuggestionIsAppliedOnceHoweverOftenItIsDelivered() {
        String issueId = submit();
        String eventId = UUID.randomUUID().toString();

        TestBroker.publish("ai-triage", "ai-triage.TriageSuggested", suggestion(eventId, issueId));
        TestBroker.publish("ai-triage", "ai-triage.TriageSuggested", suggestion(eventId, issueId));

        await().atMost(WAIT).untilAsserted(() -> assertThat(issueState(issueId)).isEqualTo("in_triage"));
        await().atMost(WAIT).untilAsserted(() -> assertThat(TestBroker.depth("issue.inbox")).isZero());
        assertThat(count("triage_suggestions")).isEqualTo(1);
        assertThat(jdbc.sql("SELECT COUNT(*) FROM processed_events WHERE event_id = :id").param("id", eventId)
                .query(Long.class).single()).isEqualTo(1);
        assertThat(TestBroker.depth("issue.inbox.dlq")).isZero();
    }

    @Test
    void dispatchsEventsMoveTheIssueAndOneItCanNeverReadGoesToTheDeadLetterQueue() {
        String issueId = submit();
        triage(issueId);
        // Issue tells Dispatch first: its projection is what lets an administrator approve a request.
        JsonNode stateChanged = next("dispatch.inbox");
        assertThat(stateChanged.get("type").asString()).isEqualTo("IssueStateChanged");
        assertThat(stateChanged.at("/data/state").asString()).isEqualTo("triaged");
        String intervention = UUID.randomUUID().toString();

        TestBroker.publish("dispatch", "dispatch.InterventionApproved", approved(intervention, issueId));
        await().atMost(WAIT).untilAsserted(() -> assertThat(count("issue_interventions")).isEqualTo(1));
        assertThat(jdbc.sql("SELECT contractor_user_id FROM issue_interventions").query(String.class).single())
                .isEqualTo(CONTRACTOR);

        // An unknown intervention state: the contract cannot be read, so retrying cannot help.
        TestBroker.publish("dispatch", "dispatch.InterventionStarted",
                dispatchEvent("InterventionStarted", intervention, 3, issueId, "not_a_state", ""));
        JsonNode dead = next("issue.inbox.dlq");
        assertThat(dead.get("type").asString()).isEqualTo("InterventionStarted");
        assertThat(count("dispatch_events")).isEqualTo(1);
    }

    @Test
    void anEventThatMustWaitIsDeliveredAgainAndThenDeadLettered() {
        String issueId = submit();
        triage(issueId);
        TestBroker.publish("dispatch", "dispatch.InterventionApproved", approved(UUID.randomUUID().toString(),
                issueId));
        await().atMost(WAIT).untilAsserted(() -> assertThat(count("issue_interventions")).isEqualTo(1));

        // A second intervention while the first is active: RETRY_LATER, back to the queue each time, never written.
        TestBroker.publish("dispatch", "dispatch.InterventionApproved", approved(UUID.randomUUID().toString(),
                issueId));
        JsonNode dead = next("issue.inbox.dlq");
        assertThat(dead.get("type").asString()).isEqualTo("InterventionApproved");
        assertThat(count("issue_interventions")).isEqualTo(1);
        assertThat(count("dispatch_events")).isEqualTo(1);
    }

    @Test
    void aProducerCanPublishOnlyUnderItsOwnPrefix() {
        // Issue's broker user writing an AI result: refused by the topic permission (ADR-003, item 2).
        assertThatThrownBy(() -> TestBroker.publish("issue", "ai-triage.TriageSuggested",
                suggestion(UUID.randomUUID().toString(), UUID.randomUUID().toString())))
                .hasStackTraceContaining("ACCESS_REFUSED");
        assertThat(TestBroker.depth("issue.inbox")).isZero();
    }
}
