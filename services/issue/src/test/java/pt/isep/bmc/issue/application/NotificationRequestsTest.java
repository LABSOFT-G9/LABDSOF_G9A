package pt.isep.bmc.issue.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static pt.isep.bmc.issue.application.SharingFixtures.A;
import static pt.isep.bmc.issue.application.SharingFixtures.ADMIN;
import static pt.isep.bmc.issue.application.SharingFixtures.CLOCK;
import static pt.isep.bmc.issue.application.SharingFixtures.NEIGHBOUR;
import static pt.isep.bmc.issue.application.SharingFixtures.NOW;
import static pt.isep.bmc.issue.application.SharingFixtures.OTHER_ADMIN;
import static pt.isep.bmc.issue.application.SharingFixtures.OUTSIDER;
import static pt.isep.bmc.issue.application.SharingFixtures.REPORTER;
import static pt.isep.bmc.issue.application.SharingFixtures.SUMMARY;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import pt.isep.bmc.issue.application.command.ApplyDispatchEventCommand;
import pt.isep.bmc.issue.application.command.ApplyDispatchEventService;
import pt.isep.bmc.issue.application.command.DecideTriageCommand;
import pt.isep.bmc.issue.application.command.DecideTriageService;
import pt.isep.bmc.issue.application.command.DispatchEventResult;
import pt.isep.bmc.issue.application.command.PublishSummaryService;
import pt.isep.bmc.issue.application.idempotency.IdempotencyKey;
import pt.isep.bmc.issue.application.port.out.OutboxEvent;
import pt.isep.bmc.issue.domain.dispatch.DispatchEvent;
import pt.isep.bmc.issue.domain.dispatch.DispatchEventType;
import pt.isep.bmc.issue.domain.dispatch.InterventionProjection;
import pt.isep.bmc.issue.domain.dispatch.InterventionState;
import pt.isep.bmc.issue.domain.dispatch.VisitWindow;
import pt.isep.bmc.issue.domain.event.NotificationRequested;
import pt.isep.bmc.issue.domain.issue.Issue;
import pt.isep.bmc.issue.domain.issue.IssueState;

/**
 * US-10-03 at the application layer: the services write their
 * {@code NotificationRequested} rows in the same transaction as the change,
 * with recipients read at that moment from memberships, reports and
 * subscriptions.
 */
class NotificationRequestsTest {

    static final UUID INTERVENTION = UUID.randomUUID();

    SharingFixtures world;
    InMemoryPorts ports;

    @BeforeEach
    void setUp() {
        world = new SharingFixtures();
        ports = world.ports;
    }

    DecideTriageService triage() {
        return new DecideTriageService(ports, ports, ports, ports, ports, ports, ports, ports, ports,
                ports.notifications(), CLOCK);
    }

    PublishSummaryService publication() {
        return world.publication();
    }

    ApplyDispatchEventService dispatch() {
        return new ApplyDispatchEventService(ports, ports, ports, ports, ports, ports, ports, ports.notifications(),
                CLOCK);
    }

    DecideTriageCommand decide(long version) {
        return new DecideTriageCommand(ADMIN, new IdempotencyKey("t" + version), world.issue.id(), version,
                "plumbing", "high", "A private reason for administrators", "c-9");
    }

    ApplyDispatchEventCommand event(String id, DispatchEventType type, long version, InterventionState state,
                                    Optional<String> code) {
        Optional<VisitWindow> window = type == DispatchEventType.BOOKING_CONFIRMED
                ? Optional.of(new VisitWindow(Instant.parse("2026-12-02T09:00:00Z"),
                        Instant.parse("2026-12-02T12:00:00Z")))
                : Optional.empty();
        return new ApplyDispatchEventCommand(new DispatchEvent(id, type, INTERVENTION, version, A, world.issue.id(),
                state, NOW.minusSeconds(5), code, window, false, Optional.empty()), "corr-d");
    }

    /** Gives Issue the intervention Dispatch approved, as {@code InterventionApproved} would. */
    void dispatched(InterventionState state, long version) {
        Issue stored = world.stored();
        ports.issues.set(0, Issue.restore(stored.id(), stored.buildingId(), stored.areaId(),
                state == InterventionState.BOOKED ? IssueState.SCHEDULED : IssueState.IN_COORDINATION,
                stored.version() + 1, stored.category().orElse(null), stored.urgency().orElse(null),
                stored.criticalCheckStatus(), stored.criticalRulesVersion().orElse(null),
                stored.publishedSummaryId().orElse(null), stored.createdAt(), stored.updatedAt()));
        ports.interventions.put(INTERVENTION, new InterventionProjection(INTERVENTION, stored.id(), state, version,
                Optional.of("contractor-1"), NOW, NOW));
    }

    @Test
    void aTriageDecisionIsWrittenWithItsEventAndNamesItAsTheSource() {
        ports.subscriptionRepository().add(world.issue.id(), OTHER_ADMIN, NOW);

        triage().decide(decide(1));

        assertThat(ports.outbox).extracting(row -> row.event().type())
                .containsExactly("IssueTriaged", "NotificationRequested", "IssueStateChanged");
        assertThat(ports.outbox).extracting(OutboxEvent::correlationId).containsOnly("c-9");
        assertThat(ports.notificationRequests()).singleElement().satisfies(request -> {
            assertThat(request.templateKey()).isEqualTo("issue.triaged");
            // The deciding administrator is left out; the subscribed one and the reporter are told.
            assertThat(request.recipients()).containsExactly(OTHER_ADMIN, REPORTER);
            assertThat(request.sourceEventId()).isEqualTo(ports.outbox.get(0).eventId().toString());
            assertThat(request.issueVersion()).isEqualTo(2);
            assertThat(request.params()).doesNotContainValue("A private reason for administrators");
        });
    }

    @Test
    void aSubscriberWhoLostAccessIsNotToldAnymore() {
        world.share();
        ports.subscriptionRepository().add(world.issue.id(), NEIGHBOUR, NOW);
        ports.subscriptionRepository().add(world.issue.id(), OUTSIDER, NOW);
        world.revoke(NEIGHBOUR);
        ports.outbox.clear();

        triage().decide(decide(2));

        // The rows stay (#147); the check is made again when recipients are chosen.
        assertThat(ports.subscriptions).hasSize(2);
        assertThat(ports.notificationRequests()).singleElement()
                .satisfies(request -> assertThat(request.recipients()).containsExactly(REPORTER));
    }

    @Test
    void publishingTellsTheBuildingButNotThePublisher() {
        publication().publish(world.publish(ADMIN, "k1", 1, SUMMARY));

        assertThat(ports.notificationRequests()).singleElement().satisfies(request -> {
            assertThat(request.templateKey()).isEqualTo("issue.summary_published");
            // The residents of the building; the other administrator is told only if they subscribed.
            assertThat(request.recipients()).containsExactly(REPORTER, NEIGHBOUR);
            assertThat(request.params()).containsEntry("areaLabel", "Garage level -1")
                    .doesNotContainValue(SUMMARY);
        });
    }

    @Test
    void aFailureWritingTheRequestRollsTheChangeBackWithIt() {
        ports.failAppendNumber = 2; // IssueTriaged, then the request fails
        assertThatThrownBy(() -> triage().decide(decide(1))).isInstanceOf(IllegalStateException.class);

        assertThat(world.stored()).isSameAs(world.issue);
        assertThat(ports.decisions).isEmpty();
        assertThat(ports.outbox).isEmpty();
    }

    @Test
    void aContractorsAnswerIsWrittenWithTheEventForTheAdministrators() {
        dispatched(InterventionState.SENT, 2);

        DispatchEventResult result = dispatch().apply(event("e-accept", DispatchEventType.CONTRACTOR_RESPONDED, 3,
                InterventionState.SCHEDULING_PENDING, Optional.of("accept")));

        assertThat(result).isEqualTo(DispatchEventResult.APPLIED);
        assertThat(ports.notificationRequests()).singleElement().satisfies(request -> {
            assertThat(request.templateKey()).isEqualTo("intervention.contractor_responded");
            assertThat(request.recipients()).containsExactly(ADMIN, OTHER_ADMIN);
            assertThat(request.sourceEventId()).isEqualTo("e-accept");
            assertThat(request.notificationId())
                    .isEqualTo(NotificationRequested.notificationIdOf("e-accept", request.templateKey(), 0));
        });
        assertThat(ports.outbox).extracting(OutboxEvent::correlationId).containsOnly("corr-d");
    }

    @Test
    void aRepeatedDispatchEventWritesNoSecondRequest() {
        dispatched(InterventionState.SENT, 2);
        ApplyDispatchEventCommand accept = event("e-accept", DispatchEventType.CONTRACTOR_RESPONDED, 3,
                InterventionState.SCHEDULING_PENDING, Optional.of("accept"));

        dispatch().apply(accept);
        assertThat(dispatch().apply(accept)).isEqualTo(DispatchEventResult.DUPLICATE);

        assertThat(ports.notificationRequests()).hasSize(1);
    }

    @Test
    void anEventThatMustWaitWritesNoRequest() {
        dispatched(InterventionState.SENT, 2);
        ApplyDispatchEventCommand other = new ApplyDispatchEventCommand(new DispatchEvent("e-other",
                DispatchEventType.COMPLETION_REPORTED, UUID.randomUUID(), 5, A, world.issue.id(),
                InterventionState.COMPLETION_REPORTED, NOW, Optional.empty(), Optional.empty(), false,
                Optional.empty()), "corr-d");

        assertThat(dispatch().apply(other)).isEqualTo(DispatchEventResult.RETRY_LATER);
        assertThat(ports.outbox).isEmpty();
    }

    @Test
    void cancellingABookedVisitUsesTheStateIssueKnewBeforeTheEvent() {
        world.share();
        ports.outbox.clear();
        dispatched(InterventionState.BOOKED, 4);

        dispatch().apply(event("e-cancel", DispatchEventType.INTERVENTION_CANCELLATION_PENDING, 5,
                InterventionState.CANCELLATION_PENDING, Optional.of("administrator_cancelled")));
        dispatch().apply(event("e-cancelled", DispatchEventType.INTERVENTION_CANCELLED, 6,
                InterventionState.CANCELLED, Optional.of("administrator_cancelled")));

        assertThat(ports.notificationRequests()).singleElement().satisfies(request -> {
            assertThat(request.templateKey()).isEqualTo("booking.cancelled");
            assertThat(request.sourceEventId()).isEqualTo("e-cancel");
            assertThat(request.recipients()).containsExactly(ADMIN, OTHER_ADMIN, REPORTER);
        });
    }

    @Test
    void aBookingTheCalendarRefusedIsToldAlthoughTheInterventionDidNotMove() {
        dispatched(InterventionState.SCHEDULING_PENDING, 3);

        assertThat(dispatch().apply(event("e-failed", DispatchEventType.BOOKING_STATE_CHANGED, 3,
                InterventionState.SCHEDULING_PENDING, Optional.of("failed"))))
                .isEqualTo(DispatchEventResult.HISTORY_ONLY);

        assertThat(ports.notificationRequests()).singleElement().satisfies(request -> {
            assertThat(request.templateKey()).isEqualTo("booking.not_recorded");
            assertThat(request.priority()).isEqualTo("high");
            assertThat(request.recipients()).containsExactly(ADMIN, OTHER_ADMIN);
        });
    }
}
