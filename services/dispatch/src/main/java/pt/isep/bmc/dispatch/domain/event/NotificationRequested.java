package pt.isep.bmc.dispatch.domain.event;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.TreeMap;
import java.util.UUID;
import pt.isep.bmc.dispatch.domain.shared.BuildingId;
import pt.isep.bmc.dispatch.domain.shared.UserId;

/**
 * Asks the Notification service to tell a contractor about their work
 * request (US-10-03; ADR-007: Dispatch requests the {@code contractor.*}
 * notifications, because it knows who the contractor is). The payload is
 * {@code contracts/proto/bmc/notification/v1/notification_requested.proto};
 * the params hold identifiers and the area label, never the scope, terms,
 * costs or a note.
 *
 * @param notificationId   the idempotency key: the same source event and template always give the same ID
 * @param sourceEventId    the {@code id} of the Dispatch event that caused it
 * @param aggregateId      the intervention, the CloudEvents {@code subject}
 * @param aggregateVersion the intervention's version when the request was written
 * @param recipients       the contractor's login, once
 * @param templateKey      a {@code contractor.*} key of Notification's {@code TemplateCatalogue}
 */
public record NotificationRequested(
        UUID notificationId,
        String sourceEventId,
        UUID aggregateId,
        long aggregateVersion,
        BuildingId buildingId,
        List<UserId> recipients,
        String templateKey,
        Map<String, String> params,
        String priority,
        Instant occurredAt) implements DomainEvent {

    public NotificationRequested {
        Objects.requireNonNull(notificationId, "notificationId");
        Objects.requireNonNull(sourceEventId, "sourceEventId");
        Objects.requireNonNull(aggregateId, "aggregateId");
        Objects.requireNonNull(buildingId, "buildingId");
        Objects.requireNonNull(templateKey, "templateKey");
        Objects.requireNonNull(priority, "priority");
        Objects.requireNonNull(occurredAt, "occurredAt");
        recipients = List.copyOf(recipients);
        if (recipients.isEmpty() || recipients.stream().distinct().count() != recipients.size()) {
            throw new IllegalArgumentException("a request names each recipient once, and at least one");
        }
        params = Collections.unmodifiableMap(new TreeMap<>(params));
    }

    /**
     * A name-based UUID of the source event and the template, so writing the request again for the same event
     * yields the same ID and Notification keeps one. The prefix differs from Issue's, so the two never collide.
     */
    public static UUID notificationIdOf(String sourceEventId, String templateKey) {
        String name = "bmc.dispatch.notification:" + sourceEventId + ":" + templateKey;
        return UUID.nameUUIDFromBytes(name.getBytes(StandardCharsets.UTF_8));
    }

    @Override
    public String type() {
        return "NotificationRequested";
    }
}
