package pt.isep.bmc.notification.it;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static pt.isep.bmc.notification.support.Fixtures.ADMIN_A;
import static pt.isep.bmc.notification.support.Fixtures.RESIDENT_A1;

import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import pt.isep.bmc.notification.support.IntegrationTestSupport;
import pt.isep.bmc.notification.support.SyntheticRequests;
import pt.isep.bmc.notification.support.TestBroker;
import tools.jackson.databind.json.JsonMapper;

/**
 * EN-02-02 (#78) with the deployment's broker (infra/rabbitmq) and
 * Notification as its own restricted broker user, which may only read
 * {@code notification.inbox}: a request from Issue or Dispatch becomes one
 * notification per recipient however often it is delivered, and one that does
 * not match the contract goes to the dead-letter queue.
 */
class MessagingIT extends IntegrationTestSupport {

    static final JsonMapper JSON = JsonMapper.builder().build();
    static final Duration WAIT = Duration.ofSeconds(30);

    @DynamicPropertySource
    static void broker(DynamicPropertyRegistry registry) {
        registry.add("spring.rabbitmq.host", TestBroker::host);
        registry.add("spring.rabbitmq.port", TestBroker::port);
        registry.add("spring.rabbitmq.username", () -> "notification");
        registry.add("spring.rabbitmq.password", () -> TestBroker.PASSWORDS.get("notification"));
        // Over src/test/resources/application.properties, which turns the consumer off for the other tests.
        registry.add("bmc.messaging.inbox.enabled", () -> "true");
        registry.add("bmc.messaging.inbox.retry-delay", () -> "50ms");
    }

    @BeforeEach
    void purge() {
        TestBroker.purge("notification.inbox", "notification.inbox.dlq");
    }

    /** The CloudEvents message Issue's or Dispatch's outbox writes for {@code request}. */
    static String message(String source, SyntheticRequests.Request request) {
        return """
                {"specversion": "1.0", "id": "%s", "type": "NotificationRequested", "source": "%s",
                 "subject": "0199f2a0-0000-7000-8000-0000000e1001", "time": "2026-11-30T10:00:00Z",
                 "datacontenttype": "application/json", "schemaversion": 1, "aggregateversion": 2,
                 "buildingid": "0199f2a0-0000-7000-8000-00000000b001", "correlationid": "%s", "data": %s}
                """.formatted(request.eventId(), source, request.correlationId(),
                JSON.writeValueAsString(request.data()));
    }

    long inbox(String recipient) {
        return jdbc.sql("SELECT COUNT(*) FROM notifications WHERE recipient_user_id = :r").param("r", recipient)
                .query(Long.class).single();
    }

    @Test
    void aRequestFromIssueBecomesOneNotificationPerRecipientHoweverOftenItArrives() {
        SyntheticRequests.Request request = triaged(RESIDENT_A1, ADMIN_A);

        TestBroker.publish("issue", "issue.NotificationRequested", message("issue", request));
        TestBroker.publish("issue", "issue.NotificationRequested", message("issue", request));

        await().atMost(WAIT).untilAsserted(() -> {
            assertThat(inbox(RESIDENT_A1)).isEqualTo(1);
            assertThat(inbox(ADMIN_A)).isEqualTo(1);
            assertThat(TestBroker.depth("notification.inbox")).isZero();
        });
        assertThat(count("notifications")).isEqualTo(2);
        assertThat(count("processed_events")).isEqualTo(1);
        assertThat(TestBroker.depth("notification.inbox.dlq")).isZero();
    }

    @Test
    void theSameNotificationFromAnotherEventIsStillStoredOnce() {
        // A producer that wrote its request twice, with two event IDs: the notificationId keeps one (ADR-007).
        SyntheticRequests.Request first = triaged(RESIDENT_A1);
        SyntheticRequests.Request again = new SyntheticRequests.Request(first.notificationId(),
                UUID.randomUUID().toString(), first.correlationId(), first.recipients(),
                first.templateKey(), first.params(), first.priority());

        TestBroker.publish("issue", "issue.NotificationRequested", message("issue", first));
        TestBroker.publish("issue", "issue.NotificationRequested", message("issue", again));

        await().atMost(WAIT).untilAsserted(() -> {
            assertThat(count("processed_events")).isEqualTo(2);
            assertThat(TestBroker.depth("notification.inbox")).isZero();
        });
        assertThat(inbox(RESIDENT_A1)).isEqualTo(1);
    }

    @Test
    void dispatchsRequestsAreReadToo() {
        SyntheticRequests.Request request = requests.request("contractor.request_sent",
                Map.of("interventionId", UUID.randomUUID().toString(), "areaLabel", "Garage level -1"),
                "0199f2a0-0000-7000-8000-000000000301");

        TestBroker.publish("dispatch", "dispatch.NotificationRequested", message("dispatch", request));

        await().atMost(WAIT).untilAsserted(() -> assertThat(inbox("0199f2a0-0000-7000-8000-000000000301"))
                .isEqualTo(1));
    }

    @Test
    void aRequestThatBreaksTheContractGoesToTheDeadLetterQueueWithoutAnotherTry() {
        SyntheticRequests.Request unknownTemplate = requests.request("issue.archived",
                Map.of("issueId", UUID.randomUUID().toString()), RESIDENT_A1);

        TestBroker.publish("issue", "issue.NotificationRequested", message("issue", unknownTemplate));

        await().atMost(WAIT).untilAsserted(() -> assertThat(TestBroker.depth("notification.inbox.dlq"))
                .isEqualTo(1));
        String dead = TestBroker.take("notification.inbox.dlq");
        assertThat(JSON.readTree(dead).get("id").asString()).isEqualTo(unknownTemplate.eventId());
        assertThat(count("notifications")).isZero();
        assertThat(count("processed_events")).isZero();
        assertThat(TestBroker.depth("notification.inbox")).isZero();
    }
}
