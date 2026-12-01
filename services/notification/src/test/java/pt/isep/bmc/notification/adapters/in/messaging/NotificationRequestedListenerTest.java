package pt.isep.bmc.notification.adapters.in.messaging;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import pt.isep.bmc.messaging.CloudEvent;
import pt.isep.bmc.messaging.inbox.RejectEventException;
import pt.isep.bmc.notification.application.command.Receipt;
import pt.isep.bmc.notification.application.port.in.ReceiveNotificationRequestUseCase;
import tools.jackson.databind.JsonNode;

/**
 * EN-02-02: what the {@code notification.inbox} handler tells the messaging
 * starter for each outcome of {@link NotificationRequestedHandler}. No
 * exception acknowledges; a {@link RejectEventException} sends the message to
 * the dead-letter queue; any other exception returns it to the queue.
 */
class NotificationRequestedListenerTest {

    static final Map<String, String> PARAMS = Map.of("issueId", NotificationRequestedHandlerTest.ISSUE,
            "resolutionKind", "validated");

    static CloudEvent event(JsonNode data) {
        return new CloudEvent(UUID.randomUUID().toString(), "NotificationRequested", "issue",
                NotificationRequestedHandlerTest.ISSUE, Instant.parse("2026-11-30T10:00:00Z"), 1, 2,
                "0199f2a0-0000-7000-8000-00000000b001", "c-listener", null, data);
    }

    static NotificationRequestedListener listener(ReceiveNotificationRequestUseCase receive) {
        return new NotificationRequestedListener(
                new NotificationRequestedHandler(receive, new SimpleMeterRegistry(), 2, Duration.ZERO));
    }

    static JsonNode valid() {
        return NotificationRequestedHandlerTest.data(UUID.randomUUID().toString(), PARAMS);
    }

    @Test
    void aDeliveredOrRepeatedRequestIsAcknowledged() {
        listener(request -> new Receipt(1, 0)).handle(event(valid()));
        listener(request -> new Receipt(0, 1)).handle(event(valid()));
    }

    @Test
    void aRequestThatBreaksTheContractGoesToTheDeadLetterQueue() {
        int[] calls = {0};
        assertThatThrownBy(() -> listener(request -> {
            calls[0]++;
            return new Receipt(1, 0);
        }).handle(event(NotificationRequestedHandlerTest.data("not-a-uuid", PARAMS))))
                .isInstanceOf(RejectEventException.class);
        assertThat(calls[0]).isZero();
    }

    @Test
    void aFailureARetryCannotFixGoesToTheDeadLetterQueue() {
        assertThatThrownBy(() -> listener(request -> {
            throw new IllegalStateException("a defect");
        }).handle(event(valid()))).isInstanceOf(RejectEventException.class);
    }

    @Test
    void anInterruptedDeliveryGoesBackToTheQueue() {
        try {
            Thread.currentThread().interrupt();
            assertThatThrownBy(() -> listener(request -> {
                throw new pt.isep.bmc.notification.application.error.StorageUnavailableException(
                        new RuntimeException("down"));
            }).handle(event(valid())))
                    .isInstanceOf(RuntimeException.class)
                    .isNotInstanceOf(RejectEventException.class);
        } finally {
            Thread.interrupted();
        }
    }
}
