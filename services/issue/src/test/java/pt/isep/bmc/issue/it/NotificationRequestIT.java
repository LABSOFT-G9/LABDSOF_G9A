package pt.isep.bmc.issue.it;

import static org.assertj.core.api.Assertions.assertThat;
import static pt.isep.bmc.issue.support.Fixtures.*;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import pt.isep.bmc.issue.adapters.in.messaging.DispatchEvents;
import pt.isep.bmc.issue.application.command.DispatchEventResult;
import pt.isep.bmc.issue.application.port.in.ApplyDispatchEventUseCase;
import pt.isep.bmc.issue.support.Api.Response;
import pt.isep.bmc.issue.support.IntegrationTestSupport;
import tools.jackson.databind.json.JsonMapper;

/**
 * US-10-03 on real MySQL: the {@code NotificationRequested} rows Issue writes
 * to its outbox, with the change that caused them, as Notification will read
 * them (the proto3 JSON of {@code bmc.notification.v1.NotificationRequested}).
 * Recipients follow today's memberships, a subscriber who lost access is left
 * out, and no row holds report text or the triage reason.
 */
class NotificationRequestIT extends IntegrationTestSupport {

    static final JsonMapper JSON = JsonMapper.builder().build();
    static final String SECRET_REPORT = "The neighbour in 2B leaves the garage door open every night.";
    static final String SECRET_REASON = "Spoke to the caretaker on the phone.";

    @Autowired
    ApplyDispatchEventUseCase dispatch;

    /** Every NotificationRequested envelope for the issue, oldest first. */
    @SuppressWarnings("unchecked")
    List<Map<String, Object>> requests(String issueId) {
        return jdbc.sql("""
                        SELECT payload FROM outbox
                         WHERE event_type = 'NotificationRequested' AND aggregate_id = :id
                         ORDER BY created_at, aggregate_version, id
                        """)
                .param("id", issueId).query(String.class).list().stream()
                .map(payload -> (Map<String, Object>) JSON.readValue(payload, Map.class))
                .toList();
    }

    @SuppressWarnings("unchecked")
    static Map<String, Object> data(Map<String, Object> envelope) {
        return (Map<String, Object>) envelope.get("data");
    }

    static Map<String, Object> withTemplate(List<Map<String, Object>> requests, String template) {
        return requests.stream().map(NotificationRequestIT::data)
                .filter(data -> template.equals(data.get("templateKey"))).reduce((a, b) -> b).orElseThrow();
    }

    String reportedIssue() {
        Response report = api.post("/reports", tokens.token(RESIDENT_A1), UUID.randomUUID().toString(),
                report(BUILDING_A, AREA_A_GARAGE, SECRET_REPORT));
        assertThat(report.status()).isEqualTo(201);
        return (String) report.json().get("issueId");
    }

    DispatchEventResult send(String eventId, String type, String issueId, String intervention, long version,
                             String state, String extra) {
        String message = """
                {"specversion": "1.0", "id": "%s", "type": "%s", "source": "/dispatch", "subject": "%s",
                 "time": "2026-11-28T10:00:00Z", "datacontenttype": "application/json", "schemaversion": 1,
                 "aggregateversion": %d, "buildingid": "%s", "correlationid": "corr-notify-it",
                 "data": {"issueId": "%s", "interventionState": "%s"%s}}
                """.formatted(eventId, type, intervention, version, BUILDING_A, issueId, state, extra);
        return dispatch.apply(DispatchEvents.parse(JSON.readTree(message)));
    }

    @Test
    void aReportIsReceiptedToItsAuthorAndAnnouncedToTheAdministratorInTheSameTransactionAndWithoutItsText() {
        String issueId = reportedIssue();

        List<Map<String, Object>> rows = jdbc.sql("""
                        SELECT routing_key, status, aggregate_id, building_id, payload FROM outbox
                         WHERE event_type = 'NotificationRequested'
                        """).query().listOfRows();
        assertThat(rows).hasSize(2).allSatisfy(row -> {
            assertThat(row).containsEntry("routing_key", "issue.NotificationRequested")
                    .containsEntry("status", "pending").containsEntry("aggregate_id", issueId)
                    .containsEntry("building_id", BUILDING_A);
            assertThat(row.get("payload").toString()).doesNotContain(SECRET_REPORT);
        });

        assertThat(requests(issueId)).allSatisfy(envelope -> assertThat(envelope)
                .containsEntry("type", "NotificationRequested").containsEntry("source", "issue")
                .containsEntry("subject", issueId).containsEntry("aggregateversion", 1));
        Map<String, Object> data = withTemplate(requests(issueId), "report.received");
        String reportSubmitted = jdbc.sql("SELECT id FROM outbox WHERE event_type = 'ReportSubmitted'")
                .query(String.class).single();
        assertThat(data).containsOnlyKeys("notificationId", "sourceEventId", "recipientUserIds", "templateKey",
                "params", "priority");
        assertThat(data).containsEntry("templateKey", "report.received")
                .containsEntry("recipientUserIds", List.of(RESIDENT_A1))
                .containsEntry("sourceEventId", reportSubmitted)
                .containsEntry("priority", "normal");
        assertThat(data.get("params")).isEqualTo(Map.of("reportId", jdbc.sql("SELECT id FROM reports").query(String.class).single()));
        assertThat(data.get("notificationId").toString()).matches("[0-9a-f-]{36}");

        // The building's administrator learns there is a new issue to triage, by ID and area label only.
        Map<String, Object> reported = withTemplate(requests(issueId), "issue.reported");
        assertThat(reported).containsEntry("recipientUserIds", List.of(ADMIN_A))
                .containsEntry("sourceEventId", reportSubmitted)
                .containsEntry("priority", "normal");
        assertThat(reported.get("params")).isEqualTo(Map.of("issueId", issueId, "areaLabel",
                jdbc.sql("SELECT label FROM areas WHERE id = :id").param("id", AREA_A_GARAGE)
                        .query(String.class).single()));
        assertThat(reported.get("notificationId")).isNotEqualTo(data.get("notificationId"));
    }

    @Test
    void triageAndPublicationReachWhoMaySeeTheIssueNowAndNotTheAdministratorWhoActed() {
        String issueId = reportedIssue();
        assertThat(triage(ADMIN_A, issueId, 1, "plumbing", "high", SECRET_REASON).status()).isEqualTo(200);
        assertThat(withTemplate(requests(issueId), "issue.triaged"))
                .containsEntry("recipientUserIds", List.of(RESIDENT_A1))
                .containsEntry("params", Map.of("issueId", issueId, "category", "plumbing", "urgency", "high"));

        assertThat(publish(ADMIN_A, issueId, 2, "The garage door on level -1 does not close fully.").status())
                .isEqualTo(200);
        assertThat(withTemplate(requests(issueId), "issue.summary_published"))
                .containsEntry("recipientUserIds", List.of(RESIDENT_A1, RESIDENT_A2))
                .containsEntry("params", Map.of("issueId", issueId, "areaLabel", "Garage level -1"));

        // A resident of the building may follow it now; one of another building may not even subscribe.
        assertThat(api.method("PUT", "/issues/" + issueId + "/subscription", tokens.token(RESIDENT_A2), null)
                .status()).isEqualTo(200);
        assertThat(triage(ADMIN_A, issueId, 3, "plumbing", "critical", SECRET_REASON).status()).isEqualTo(200);
        assertThat(withTemplate(requests(issueId), "issue.triaged"))
                .containsEntry("recipientUserIds", List.of(RESIDENT_A1, RESIDENT_A2));

        try {
            setResidentStatus(RESIDENT_A2, "revoked");
            assertThat(triage(ADMIN_A, issueId, 4, "plumbing", "high", SECRET_REASON).status()).isEqualTo(200);
            // The subscription row is kept, but its owner can no longer open the issue.
            assertThat(count("issue_subscriptions")).isEqualTo(1);
            assertThat(withTemplate(requests(issueId), "issue.triaged"))
                    .containsEntry("recipientUserIds", List.of(RESIDENT_A1));
        } finally {
            setResidentStatus(RESIDENT_A2, "active");
        }

        assertThat(requests(issueId)).extracting(r -> JSON.writeValueAsString(r))
                .noneMatch(payload -> payload.contains(SECRET_REPORT) || payload.contains(SECRET_REASON));
        assertThat(requests(issueId)).extracting(r -> data(r).get("notificationId")).doesNotHaveDuplicates();
    }

    @Test
    void dispatchsUpdatesReachTheAdministratorsAndTheReporterOnceEach() {
        String issueId = reportedIssue();
        assertThat(triage(ADMIN_A, issueId, 1, "plumbing", "high", SECRET_REASON).status()).isEqualTo(200);
        String intervention = UUID.randomUUID().toString();
        String accepted = UUID.randomUUID().toString();

        send(UUID.randomUUID().toString(), "InterventionApproved", issueId, intervention, 2, "sent",
                ", \"contractorUserId\": \"" + CONTRACTOR + "\", \"contractorDisplayName\": \"Synthetic Plumbing Co.\","
                        + " \"approvedProposalVersion\": 1");
        send(accepted, "ContractorResponded", issueId, intervention, 3, "scheduling_pending",
                ", \"decision\": \"accept\", \"proposalVersion\": 1");
        // Delivered again: recorded once, so asked once.
        assertThat(send(accepted, "ContractorResponded", issueId, intervention, 3, "scheduling_pending",
                ", \"decision\": \"accept\", \"proposalVersion\": 1")).isEqualTo(DispatchEventResult.DUPLICATE);
        send(UUID.randomUUID().toString(), "BookingConfirmed", issueId, intervention, 4, "booked",
                ", \"window\": {\"start\": \"2026-12-02T09:00:00Z\", \"end\": \"2026-12-02T12:00:00Z\"},"
                        + " \"source\": \"calendar\"");
        send(UUID.randomUUID().toString(), "InterventionStarted", issueId, intervention, 5, "in_progress", "");
        send(UUID.randomUUID().toString(), "CompletionReported", issueId, intervention, 6, "completion_reported", "");

        List<Map<String, Object>> requests = requests(issueId);
        // report.received and issue.reported share the report's version and time, so only their set is fixed.
        assertThat(requests.subList(0, 2)).extracting(r -> data(r).get("templateKey"))
                .containsExactlyInAnyOrder("report.received", "issue.reported");
        assertThat(requests.subList(2, requests.size())).extracting(r -> data(r).get("templateKey")).containsExactly(
                "issue.triaged", "intervention.contractor_responded", "booking.confirmed", "intervention.completed");
        assertThat(withTemplate(requests, "intervention.contractor_responded"))
                .containsEntry("recipientUserIds", List.of(ADMIN_A))
                .containsEntry("sourceEventId", accepted)
                .containsEntry("params", Map.of("issueId", issueId, "interventionId", intervention,
                        "response", "accept"));
        assertThat(withTemplate(requests, "booking.confirmed"))
                .containsEntry("recipientUserIds", List.of(RESIDENT_A1, ADMIN_A))
                .containsEntry("params", Map.of("issueId", issueId, "interventionId", intervention,
                        "windowStart", "2026-12-02T09:00:00Z", "windowEnd", "2026-12-02T12:00:00Z"));
        assertThat(withTemplate(requests, "intervention.completed"))
                .containsEntry("recipientUserIds", List.of(RESIDENT_A1, ADMIN_A));
        // Every request carries the correlation ID of the Dispatch event that caused it.
        assertThat(requests.subList(3, requests.size())).allSatisfy(r ->
                assertThat(r).containsEntry("correlationid", "corr-notify-it"));
        // The contractor is Dispatch's to tell: Issue writes no contractor.* request.
        assertThat(requests.toString()).doesNotContain(CONTRACTOR);
    }

    @Test
    void aBookingTheCalendarRefusedIsUrgentForTheAdministratorsOnly() {
        String issueId = reportedIssue();
        assertThat(triage(ADMIN_A, issueId, 1, "plumbing", "high", SECRET_REASON).status()).isEqualTo(200);
        String intervention = UUID.randomUUID().toString();
        send(UUID.randomUUID().toString(), "InterventionApproved", issueId, intervention, 2, "sent",
                ", \"contractorUserId\": \"" + CONTRACTOR + "\", \"contractorDisplayName\": \"Synthetic Plumbing Co.\","
                        + " \"approvedProposalVersion\": 1");

        assertThat(send(UUID.randomUUID().toString(), "BookingStateChanged", issueId, intervention, 2,
                "scheduling_pending", ", \"bookingState\": \"failed\""))
                .isEqualTo(DispatchEventResult.HISTORY_ONLY);

        assertThat(withTemplate(requests(issueId), "booking.not_recorded"))
                .containsEntry("recipientUserIds", List.of(ADMIN_A))
                .containsEntry("priority", "high");
    }
}
