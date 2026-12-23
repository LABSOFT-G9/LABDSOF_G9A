package pt.isep.bmc.dispatch.adapters.in.messaging;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;
import pt.isep.bmc.dispatch.application.command.IssueClosure;
import pt.isep.bmc.dispatch.domain.projection.ProjectedIssue;
import pt.isep.bmc.dispatch.domain.projection.ProjectedMembership;
import pt.isep.bmc.messaging.CloudEvent;
import pt.isep.bmc.messaging.inbox.RejectEventException;
import tools.jackson.databind.json.JsonMapper;

/**
 * EN-02-02: Dispatch's handlers on {@code dispatch.inbox} read Issue's event
 * with {@link IssueEvents} and call the use case; a {@code data} they cannot
 * read is a {@link RejectEventException}, so it goes to the dead-letter queue.
 */
class IssueEventHandlersTest {

    static final JsonMapper JSON = JsonMapper.builder().build();
    static final Instant NOW = Instant.parse("2026-11-30T10:00:00Z");
    static final Clock CLOCK = Clock.fixed(NOW, ZoneOffset.UTC);
    static final String ISSUE = "0199f2a0-0000-7000-8000-0000000e1001";
    static final String BUILDING = "0199f2a0-0000-7000-8000-00000000b001";

    static CloudEvent event(String type, String data) {
        return new CloudEvent("0199f2a0-0000-7000-8000-0000000f0001", type, "issue", ISSUE, NOW, 1, 3, BUILDING,
                "corr-issue-1", null, JSON.readTree(data));
    }

    @Test
    void anIssueStateChangeReachesTheProjectionWhenDispatchAppliesIt() {
        List<ProjectedIssue> applied = new ArrayList<>();
        IssueEventHandlers.issueStateChanged(issue -> applied.add(issue), CLOCK).handle(event("IssueStateChanged", """
                {"issueId": "%s", "buildingId": "%s", "state": "triaged", "version": 3, "dispatchable": true,
                 "category": "plumbing", "urgency": "high", "areaLabel": "Garage level -1"}
                """.formatted(ISSUE, BUILDING)));

        assertThat(applied).singleElement().satisfies(issue -> {
            assertThat(issue.issueId().value().toString()).isEqualTo(ISSUE);
            assertThat(issue.state()).isEqualTo("triaged");
            assertThat(issue.version()).isEqualTo(3);
            assertThat(issue.appliedAt()).isEqualTo(NOW);
        });
    }

    @Test
    void aGrantAndARevocationSetWhetherTheMembershipIsActive() {
        List<ProjectedMembership> applied = new ArrayList<>();
        String data = """
                {"membershipId": "0199f2a0-0000-7000-8000-00000000d004", "userId": "admin-a", "buildingId": "%s",
                 "role": "administrator", "version": 2}
                """.formatted(BUILDING);
        IssueEventHandlers.membership(IssueEvents.MEMBERSHIP_GRANTED, m -> applied.add(m), CLOCK)
                .handle(event("MembershipGranted", data));
        IssueEventHandlers.membership(IssueEvents.MEMBERSHIP_REVOKED, m -> applied.add(m), CLOCK)
                .handle(event("MembershipRevoked", data));

        assertThat(applied).extracting(ProjectedMembership::active).containsExactly(true, false);
        assertThat(applied).allSatisfy(m -> assertThat(m.validFrom()).as("no validity sent: no bound").isNull());
    }

    @Test
    void aGrantKeepsItsValiditySoDispatchStopsCountingItWhenItEnds() {
        List<ProjectedMembership> applied = new ArrayList<>();
        String data = """
                {"membershipId": "0199f2a0-0000-7000-8000-00000000d004", "userId": "admin-a", "buildingId": "%s",
                 "role": "administrator", "version": 1, "validFrom": "2026-01-01T00:00:00Z",
                 "validUntil": "2026-12-31T00:00:00.250Z"}
                """.formatted(BUILDING);
        IssueEventHandlers.membership(IssueEvents.MEMBERSHIP_GRANTED, m -> applied.add(m), CLOCK)
                .handle(event("MembershipGranted", data));

        assertThat(applied).singleElement().satisfies(m -> {
            assertThat(m.validFrom()).isEqualTo(Instant.parse("2026-01-01T00:00:00Z"));
            assertThat(m.validUntil()).isEqualTo(Instant.parse("2026-12-31T00:00:00.250Z"));
            assertThat(m.isActiveAdministratorAt(NOW)).isTrue();
            assertThat(m.isActiveAdministratorAt(Instant.parse("2026-12-31T00:00:00.250Z"))).isFalse();
        });
    }

    @Test
    void aClosureCarriesTheIssuesVersionAndTheEventsCorrelationId() {
        List<IssueClosure> applied = new ArrayList<>();
        IssueEventHandlers.closure(IssueEvents.ISSUE_RESOLVED, closure -> {
            applied.add(closure);
            return 1;
        }).handle(event("IssueResolved", "{\"issueId\": \"" + ISSUE + "\"}"));

        assertThat(applied).singleElement().satisfies(closure -> {
            assertThat(closure.kind()).isEqualTo(IssueClosure.Kind.RESOLVED);
            assertThat(closure.issueVersion()).as("the envelope's aggregateversion").isEqualTo(3);
            assertThat(closure.correlationId()).isEqualTo("corr-issue-1");
        });
    }

    @Test
    void dataDispatchCannotReadIsRejectedNamingTheFieldOnly() {
        assertThatThrownBy(() -> IssueEventHandlers.issueStateChanged(issue -> true, CLOCK)
                .handle(event("IssueStateChanged", "{\"issueId\": \"" + ISSUE + "\", \"state\": \"triaged\"}")))
                .isInstanceOf(RejectEventException.class)
                .hasMessage("event data lacks buildingId");
        assertThatThrownBy(() -> IssueEventHandlers.closure(IssueEvents.ISSUE_CANCELLED, closure -> 0)
                .handle(event("IssueCancelled", "{\"issueId\": \"not-a-uuid\"}")))
                .isInstanceOf(RejectEventException.class);
        assertThatThrownBy(() -> IssueEventHandlers.membership(IssueEvents.MEMBERSHIP_GRANTED, m -> true, CLOCK)
                .handle(event("MembershipGranted", """
                        {"membershipId": "0199f2a0-0000-7000-8000-00000000d004", "userId": "admin-a",
                         "buildingId": "%s", "role": "administrator", "version": 1, "validUntil": "next year"}
                        """.formatted(BUILDING))))
                .isInstanceOf(RejectEventException.class)
                .hasMessage("event data has an unreadable validUntil");
    }
}
