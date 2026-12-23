package pt.isep.bmc.issue.adapters.out.outbox;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.google.protobuf.Message;
import com.google.protobuf.util.JsonFormat;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import pt.isep.bmc.issue.domain.building.AreaKind;
import pt.isep.bmc.issue.domain.building.BuildingId;
import pt.isep.bmc.issue.domain.event.DomainEvent;
import pt.isep.bmc.issue.domain.event.IssueStateChanged;
import pt.isep.bmc.issue.domain.event.MembershipGranted;
import pt.isep.bmc.issue.domain.event.NotificationRequested;
import pt.isep.bmc.issue.domain.event.TriageRequested;
import pt.isep.bmc.issue.domain.issue.IssueCategory;
import pt.isep.bmc.issue.domain.issue.IssueId;
import pt.isep.bmc.issue.domain.issue.IssueState;
import pt.isep.bmc.issue.domain.issue.IssueUrgency;
import pt.isep.bmc.issue.domain.membership.MembershipId;
import pt.isep.bmc.issue.domain.membership.MembershipRole;
import pt.isep.bmc.issue.domain.membership.UserId;
import pt.isep.bmc.issue.domain.report.ReportText;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * The outbox payloads are the generated types of contracts/proto, written as
 * proto3 JSON (EN-02-02, #78): each one reads back into its generated type, and
 * the JSON follows the rules in contracts/README.md.
 */
class OutboxWriterTest {

    private static final IssueId ISSUE = new IssueId(UUID.fromString("0199f2a1-0000-7000-8000-000000002001"));
    private static final BuildingId BUILDING = new BuildingId(UUID.fromString("0199f2a0-0000-7000-8000-00000000b001"));
    private static final Instant NOW = Instant.parse("2026-11-03T09:40:27Z");

    private final OutboxWriter writer = new OutboxWriter(null, JsonMapper.builder().build());

    @Test
    void anUndecidedIssueLeavesItsOptionalFieldsOutAndPrintsItsDefaults() {
        JsonNode data = payload(new IssueStateChanged(ISSUE, BUILDING, IssueState.RECEIVED, 1, false,
                Optional.empty(), Optional.empty(), "Garage level -1", Optional.empty(), NOW));

        assertThat(data.propertyNames()).containsExactly("issueId", "buildingId", "state", "version", "dispatchable",
                "areaLabel");
        assertThat(data.get("version").isInt()).isTrue();
        assertThat(data.get("dispatchable").asBoolean()).isFalse();
    }

    @Test
    void aTriagedIssueCarriesItsCategoryAndUrgency() {
        IssueStateChanged event = new IssueStateChanged(ISSUE, BUILDING, IssueState.TRIAGED, 3, true,
                Optional.of(IssueCategory.PLUMBING), Optional.of(IssueUrgency.HIGH), "Garage level -1",
                Optional.empty(), NOW);

        JsonNode data = payload(event);

        assertThat(data.get("category").asString()).isEqualTo("plumbing");
        assertThat(data.get("urgency").asString()).isEqualTo("high");
        assertThat(data.get("version").asInt()).isEqualTo(3);
        assertThat(readBack(data, pt.isep.bmc.contracts.issue.v1.IssueStateChanged.newBuilder()))
                .isEqualTo(OutboxWriter.data(event));
    }

    @Test
    void anOpenEndedMembershipLeavesValidUntilOut() {
        MembershipGranted event = new MembershipGranted(new MembershipId(UUID.randomUUID()), new UserId("kc-admin-a"),
                BUILDING, MembershipRole.ADMINISTRATOR, 2, Instant.parse("2026-11-01T00:00:00Z"), null, NOW);

        JsonNode data = payload(event);

        assertThat(data.get("validFrom").asString()).isEqualTo("2026-11-01T00:00:00Z");
        assertThat(data.has("validUntil")).isFalse();
        assertThat(readBack(data, pt.isep.bmc.contracts.issue.v1.MembershipGranted.newBuilder()))
                .isEqualTo(OutboxWriter.data(event));
    }

    @Test
    void aBoundedMembershipCarriesValidUntilAsRfc3339() {
        JsonNode data = payload(new MembershipGranted(new MembershipId(UUID.randomUUID()), new UserId("kc-resident"),
                BUILDING, MembershipRole.RESIDENT, 1, Instant.parse("2026-11-01T00:00:00Z"),
                Instant.parse("2027-01-31T23:59:59.500Z"), NOW));

        assertThat(data.get("validUntil").asString()).isEqualTo("2027-01-31T23:59:59.500Z");
    }

    @Test
    void aNotificationCarriesItsRecipientsAndParams() {
        NotificationRequested event = new NotificationRequested(UUID.randomUUID(), "source-event", ISSUE, BUILDING, 2,
                List.of(new UserId("kc-admin-a"), new UserId("kc-admin-b")), "issue.triaged",
                Map.of("reportId", "r-1"), "normal", NOW);

        JsonNode data = payload(event);

        assertThat(data.get("recipientUserIds").values()).extracting(JsonNode::asString)
                .containsExactly("kc-admin-a", "kc-admin-b");
        assertThat(data.get("params").get("reportId").asString()).isEqualTo("r-1");
        assertThat(data.has("recipientAddress")).isFalse();
        assertThat(data.has("inviteLink")).isFalse();
        assertThat(readBack(data, pt.isep.bmc.contracts.notification.v1.NotificationRequested.newBuilder()))
                .isEqualTo(OutboxWriter.data(event));
    }

    @Test
    void aTriageRequestCarriesTheReportText() {
        TriageRequested event = new TriageRequested(ISSUE, 1, BUILDING, AreaKind.COMMON_AREA,
                ReportText.of("Water is dripping from the ceiling"), NOW);

        JsonNode data = payload(event);

        assertThat(data.get("issueVersion").isInt()).isTrue();
        assertThat(data.get("areaKind").asString()).isEqualTo("common_area");
        assertThat(readBack(data, pt.isep.bmc.contracts.issue.v1.TriageRequested.newBuilder()))
                .isEqualTo(OutboxWriter.data(event));
    }

    @Test
    void aVersionBeyondInt32IsRefusedNotTruncated() {
        IssueStateChanged event = new IssueStateChanged(ISSUE, BUILDING, IssueState.RECEIVED, 1L + Integer.MAX_VALUE,
                false, Optional.empty(), Optional.empty(), "Garage level -1", Optional.empty(), NOW);

        assertThatThrownBy(() -> OutboxWriter.data(event)).isInstanceOf(ArithmeticException.class);
    }

    private JsonNode payload(DomainEvent event) {
        return writer.proto3Json(OutboxWriter.data(event));
    }

    /** What a consumer with the generated types reads (contracts/README.md: unknown fields ignored). */
    private static Message readBack(JsonNode data, Message.Builder builder) {
        try {
            JsonFormat.parser().ignoringUnknownFields().merge(data.toString(), builder);
        } catch (com.google.protobuf.InvalidProtocolBufferException e) {
            throw new AssertionError(e);
        }
        return builder.build();
    }
}
