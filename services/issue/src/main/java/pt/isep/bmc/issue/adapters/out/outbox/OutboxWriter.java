package pt.isep.bmc.issue.adapters.out.outbox;

import com.google.protobuf.InvalidProtocolBufferException;
import com.google.protobuf.Message;
import com.google.protobuf.Timestamp;
import com.google.protobuf.util.JsonFormat;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import pt.isep.bmc.issue.application.port.out.EventOutbox;
import pt.isep.bmc.issue.application.port.out.OutboxEvent;
import pt.isep.bmc.issue.domain.event.DomainEvent;
import pt.isep.bmc.issue.domain.event.IssueCancelled;
import pt.isep.bmc.issue.domain.event.IssueReopened;
import pt.isep.bmc.issue.domain.event.IssueResolved;
import pt.isep.bmc.issue.domain.event.IssueStateChanged;
import pt.isep.bmc.issue.domain.event.IssueSummaryPublished;
import pt.isep.bmc.issue.domain.event.IssueTriaged;
import pt.isep.bmc.issue.domain.event.MembershipGranted;
import pt.isep.bmc.issue.domain.event.MembershipRevoked;
import pt.isep.bmc.issue.domain.event.NotificationRequested;
import pt.isep.bmc.issue.domain.event.ReportSubmitted;
import pt.isep.bmc.issue.domain.event.TriageRequested;
import pt.isep.bmc.issue.domain.issue.IssueCategory;
import pt.isep.bmc.issue.domain.issue.IssueUrgency;
import pt.isep.bmc.issue.domain.issue.SummaryId;
import pt.isep.bmc.issue.domain.issue.TriageDecision;
import pt.isep.bmc.issue.domain.membership.UserId;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Writes each event as a CloudEvents 1.0 structured JSON message in a
 * {@code pending} outbox row, in the caller's transaction (ADR-003, technical
 * design 4.4). Routing key {@code issue.<eventType>}.
 *
 * <p>The publisher that sends pending rows to {@code bmc.events} with publisher
 * confirms is the shared messaging starter's (EN-02-02, #78). The
 * {@code data} member is built with the Java types generated from
 * {@code contracts/proto} and written in the proto3 JSON mapping, with fields
 * that hold their default printed too. Payloads are never logged:
 * {@code TriageRequested} carries report text.
 */
@Component
class OutboxWriter implements EventOutbox {

    static final String SOURCE = "issue";
    static final int SCHEMA_VERSION = 1;

    private static final JsonFormat.Printer PRINTER =
            JsonFormat.printer().alwaysPrintFieldsWithNoPresence().omittingInsignificantWhitespace();

    private final JdbcClient jdbc;
    private final JsonMapper json;

    OutboxWriter(JdbcClient jdbc, JsonMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    @Override
    public void append(OutboxEvent outboxEvent) {
        insert(outboxEvent, """
                INSERT INTO outbox
                  (id, event_type, routing_key, aggregate_id, aggregate_version, building_id,
                   correlation_id, payload, status, attempts, created_at)
                VALUES (:id, :type, :routingKey, :aggregateId, :aggregateVersion, :buildingId,
                        :correlationId, :payload, 'pending', 0, :createdAt)
                """);
    }

    @Override
    public boolean appendIfAbsent(OutboxEvent outboxEvent) {
        // One statement, so two writers cannot both pass the check: the second
        // insert waits on the primary key and then finds the row.
        return insert(outboxEvent, """
                INSERT INTO outbox
                  (id, event_type, routing_key, aggregate_id, aggregate_version, building_id,
                   correlation_id, payload, status, attempts, created_at)
                SELECT :id, :type, :routingKey, :aggregateId, :aggregateVersion, :buildingId,
                       :correlationId, :payload, 'pending', 0, :createdAt
                  FROM DUAL
                 WHERE NOT EXISTS (SELECT 1 FROM outbox WHERE id = :id)
                """) == 1;
    }

    private int insert(OutboxEvent outboxEvent, String sql) {
        DomainEvent event = outboxEvent.event();
        Map<String, Object> envelope = new LinkedHashMap<>();
        envelope.put("specversion", "1.0");
        envelope.put("id", outboxEvent.eventId().toString());
        envelope.put("type", event.type());
        envelope.put("source", SOURCE);
        envelope.put("subject", event.aggregateId().toString());
        envelope.put("time", DateTimeFormatter.ISO_INSTANT.format(event.occurredAt()));
        envelope.put("datacontenttype", "application/json");
        envelope.put("schemaversion", SCHEMA_VERSION);
        envelope.put("aggregateversion", event.aggregateVersion());
        envelope.put("buildingid", event.buildingId().toString());
        envelope.put("correlationid", outboxEvent.correlationId());
        envelope.put("data", proto3Json(data(event)));

        return jdbc.sql(sql)
                .param("id", outboxEvent.eventId().toString())
                .param("type", event.type())
                .param("routingKey", SOURCE + "." + event.type())
                .param("aggregateId", event.aggregateId().toString())
                .param("aggregateVersion", event.aggregateVersion())
                .param("buildingId", event.buildingId().toString())
                .param("correlationId", outboxEvent.correlationId())
                .param("payload", json.writeValueAsString(envelope))
                .param("createdAt", column(event.occurredAt()))
                .update();
    }

    /**
     * The event's payload as the generated type of its {@code .proto} message,
     * the only source of the payload fields (contracts/README.md).
     */
    static Message data(DomainEvent event) {
        return switch (event) {
            case ReportSubmitted e -> pt.isep.bmc.contracts.issue.v1.ReportSubmitted.newBuilder()
                    .setReportId(e.reportId().toString())
                    .setIssueId(e.issueId().toString())
                    .setAreaId(e.areaId().toString())
                    .build();
            case IssueTriaged e -> pt.isep.bmc.contracts.issue.v1.IssueTriaged.newBuilder()
                    .setIssueId(e.issueId().toString())
                    .setCategory(e.category().value())
                    .setUrgency(e.urgency().value())
                    .setDecisionSource(TriageDecision.SOURCE_HUMAN)
                    .build();
            case IssueStateChanged e -> {
                // Undecided values stay unset, never a made-up default: proto3 JSON leaves them out.
                var data = pt.isep.bmc.contracts.issue.v1.IssueStateChanged.newBuilder()
                        .setIssueId(e.issueId().toString())
                        .setBuildingId(e.buildingId().toString())
                        .setState(e.state().value())
                        .setVersion(Math.toIntExact(e.issueVersion()))
                        .setDispatchable(e.dispatchable())
                        .setAreaLabel(e.areaLabel());
                e.category().map(IssueCategory::value).ifPresent(data::setCategory);
                e.urgency().map(IssueUrgency::value).ifPresent(data::setUrgency);
                e.publishedSummaryId().map(SummaryId::toString).ifPresent(data::setPublishedSummaryId);
                yield data.build();
            }
            case IssueResolved e -> {
                var data = pt.isep.bmc.contracts.issue.v1.IssueResolved.newBuilder()
                        .setIssueId(e.issueId().toString())
                        .setResolutionKind(e.resolutionKind().value());
                e.activeInterventionId().ifPresent(id -> data.setActiveInterventionId(id.toString()));
                yield data.build();
            }
            case IssueCancelled e -> {
                var data = pt.isep.bmc.contracts.issue.v1.IssueCancelled.newBuilder()
                        .setIssueId(e.issueId().toString());
                e.activeInterventionId().ifPresent(id -> data.setActiveInterventionId(id.toString()));
                yield data.build();
            }
            case IssueReopened e -> pt.isep.bmc.contracts.issue.v1.IssueReopened.newBuilder()
                    .setIssueId(e.issueId().toString())
                    .setReasonCode(e.reasonCode().value())
                    .build();
            case IssueSummaryPublished e -> pt.isep.bmc.contracts.issue.v1.IssueSummaryPublished.newBuilder()
                    .setIssueId(e.issueId().toString())
                    .setSummaryId(e.summaryId().toString())
                    .build();
            case MembershipGranted e -> {
                // An open-ended membership leaves validUntil unset.
                var data = pt.isep.bmc.contracts.issue.v1.MembershipGranted.newBuilder()
                        .setMembershipId(e.membershipId().toString())
                        .setUserId(e.userId().value())
                        .setBuildingId(e.buildingId().toString())
                        .setRole(e.role().value())
                        .setVersion(Math.toIntExact(e.membershipVersion()))
                        .setValidFrom(timestamp(e.validFrom()));
                if (e.validUntil() != null) {
                    data.setValidUntil(timestamp(e.validUntil()));
                }
                yield data.build();
            }
            case MembershipRevoked e -> pt.isep.bmc.contracts.issue.v1.MembershipRevoked.newBuilder()
                    .setMembershipId(e.membershipId().toString())
                    .setUserId(e.userId().value())
                    .setBuildingId(e.buildingId().toString())
                    .setRole(e.role().value())
                    .setVersion(Math.toIntExact(e.membershipVersion()))
                    .build();
            // No address or link: no invitation here.
            case NotificationRequested e -> pt.isep.bmc.contracts.notification.v1.NotificationRequested.newBuilder()
                    .setNotificationId(e.notificationId().toString())
                    .setSourceEventId(e.sourceEventId())
                    .addAllRecipientUserIds(e.recipients().stream().map(UserId::value).toList())
                    .setTemplateKey(e.templateKey())
                    .putAllParams(e.params())
                    .setPriority(e.priority())
                    .build();
            case TriageRequested e -> pt.isep.bmc.contracts.issue.v1.TriageRequested.newBuilder()
                    .setIssueId(e.issueId().toString())
                    .setIssueVersion(Math.toIntExact(e.issueVersion()))
                    .setBuildingId(e.buildingId().toString())
                    .setAreaKind(e.areaKind().value())
                    .setText(e.text().value())
                    .build();
        };
    }

    /** proto3 JSON of {@code data}, defaults included (contracts/README.md, "Rules for the payloads"). */
    JsonNode proto3Json(Message data) {
        try {
            return json.readTree(PRINTER.print(data));
        } catch (InvalidProtocolBufferException e) {
            // Only a type with Any fields it cannot resolve; no event payload has one.
            throw new IllegalStateException("Cannot print " + data.getDescriptorForType().getFullName(), e);
        }
    }

    private static Timestamp timestamp(Instant instant) {
        return Timestamp.newBuilder().setSeconds(instant.getEpochSecond()).setNanos(instant.getNano()).build();
    }

    private static LocalDateTime column(Instant instant) {
        return LocalDateTime.ofInstant(instant, ZoneOffset.UTC);
    }
}
