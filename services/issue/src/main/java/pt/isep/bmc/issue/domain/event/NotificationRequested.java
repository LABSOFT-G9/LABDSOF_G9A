package pt.isep.bmc.issue.domain.event;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.TreeMap;
import java.util.UUID;
import pt.isep.bmc.issue.domain.building.BuildingId;
import pt.isep.bmc.issue.domain.issue.IssueId;
import pt.isep.bmc.issue.domain.membership.UserId;

/**
 * Asks the Notification service to notify people about an issue (US-10-03;
 * technical design 4.4, ADR-007). Issue has chosen the recipients; the
 * payload is {@code contracts/proto/bmc/notification/v1/notification_requested.proto}.
 * The params hold identifiers, codes, a place label and times, never report
 * text, notes or costs.
 *
 * @param notificationId the idempotency key: the same source event, template and part always give the same ID
 * @param sourceEventId  the {@code id} of the event that caused it: Issue's own, or Dispatch's
 * @param issueVersion   the issue's version when the request was written, for the envelope
 * @param recipients     1 to {@value #MAX_RECIPIENTS} users, in a stable order
 * @param templateKey    a key of Notification's {@code TemplateCatalogue}
 * @param priority       {@code low}, {@code normal} or {@code high}
 */
public record NotificationRequested(
        UUID notificationId,
        String sourceEventId,
        IssueId issueId,
        BuildingId buildingId,
        long issueVersion,
        List<UserId> recipients,
        String templateKey,
        Map<String, String> params,
        String priority,
        Instant occurredAt)
        implements DomainEvent {

    /** Notification refuses more; a larger audience is split into several requests. */
    public static final int MAX_RECIPIENTS = 500;

    public NotificationRequested {
        Objects.requireNonNull(notificationId, "notificationId");
        Objects.requireNonNull(sourceEventId, "sourceEventId");
        Objects.requireNonNull(issueId, "issueId");
        Objects.requireNonNull(buildingId, "buildingId");
        Objects.requireNonNull(templateKey, "templateKey");
        Objects.requireNonNull(priority, "priority");
        Objects.requireNonNull(occurredAt, "occurredAt");
        recipients = List.copyOf(recipients);
        if (recipients.isEmpty() || recipients.size() > MAX_RECIPIENTS) {
            throw new IllegalArgumentException("a request has 1 to " + MAX_RECIPIENTS + " recipients");
        }
        if (recipients.stream().distinct().count() != recipients.size()) {
            throw new IllegalArgumentException("each recipient once");
        }
        params = Collections.unmodifiableMap(new TreeMap<>(params));
    }

    /**
     * The notification ID of one part of a request: a name-based UUID of the source event, the template and the
     * part, so writing the request again for the same event yields the same ID and Notification keeps one.
     */
    public static UUID notificationIdOf(String sourceEventId, String templateKey, int part) {
        String name = "bmc.issue.notification:" + sourceEventId + ":" + templateKey + ":" + part;
        return UUID.nameUUIDFromBytes(name.getBytes(StandardCharsets.UTF_8));
    }

    @Override
    public String type() {
        return "NotificationRequested";
    }

    @Override
    public UUID aggregateId() {
        return issueId.value();
    }

    @Override
    public long aggregateVersion() {
        return issueVersion;
    }
}
