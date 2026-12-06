package pt.isep.bmc.dispatch.domain;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.entry;
import static pt.isep.bmc.dispatch.domain.DomainFixtures.*;

import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import pt.isep.bmc.dispatch.domain.booking.BookingSource;
import pt.isep.bmc.dispatch.domain.event.BookingConfirmed;
import pt.isep.bmc.dispatch.domain.event.ContractorResponded;
import pt.isep.bmc.dispatch.domain.event.DomainEvent;
import pt.isep.bmc.dispatch.domain.event.InterventionApproved;
import pt.isep.bmc.dispatch.domain.event.InterventionCancellationPending;
import pt.isep.bmc.dispatch.domain.event.InterventionCancelled;
import pt.isep.bmc.dispatch.domain.event.InterventionTermsChanged;
import pt.isep.bmc.dispatch.domain.event.NotificationRequested;
import pt.isep.bmc.dispatch.domain.event.ReworkRequested;
import pt.isep.bmc.dispatch.domain.intervention.CancelReason;
import pt.isep.bmc.dispatch.domain.intervention.Intervention;
import pt.isep.bmc.dispatch.domain.intervention.InterventionId;
import pt.isep.bmc.dispatch.domain.intervention.InterventionState;
import pt.isep.bmc.dispatch.domain.intervention.ResponseDecision;
import pt.isep.bmc.dispatch.domain.intervention.TimeWindow;
import pt.isep.bmc.dispatch.domain.notification.ContractorNotifications;
import pt.isep.bmc.dispatch.domain.shared.UserId;

/** US-10-03, ADR-007: which notification a Dispatch event leads to for the contractor. */
class ContractorNotificationsTest {

    static final UserId CONTRACTOR = new UserId("0199f2a0-0000-7000-8000-000000000301");
    static final String SOURCE = "0199f2a0-0000-7000-8000-0000000e0001";
    static final UUID INTERVENTION = UUID.fromString("0199f2a0-0000-7000-8000-0000000d0001");

    final AtomicInteger lookups = new AtomicInteger();
    final Supplier<Optional<UserId>> contractor = () -> {
        lookups.incrementAndGet();
        return Optional.of(CONTRACTOR);
    };

    static Intervention in(InterventionState state, boolean contacted) {
        Intervention draft = Intervention.draft(new InterventionId(INTERVENTION), ISSUE, BUILDING_A, contractorId(1),
                3, NOW, ADMIN_A, NOW);
        return new Intervention(draft.id(), draft.issueId(), draft.buildingId(), draft.contractorId(), state, 5, 1,
                Optional.of(1), Optional.of(1), contacted, Optional.empty(), Optional.empty(), 3, NOW, ADMIN_A, NOW,
                NOW);
    }

    Optional<NotificationRequested> notify(DomainEvent event, Intervention before) {
        return ContractorNotifications.forEvent(event, SOURCE, before, contractor, "Garage level -1");
    }

    static InterventionCancelled cancelled() {
        return new InterventionCancelled(INTERVENTION, 6, BUILDING_A, NOW, ISSUE, CancelReason.NO_LONGER_NEEDED,
                InterventionState.CANCELLED);
    }

    @Test
    void anApprovedRequestTellsItsContractorWithTheAreaAndNoTerms() {
        InterventionApproved approved = new InterventionApproved(INTERVENTION, 6, BUILDING_A, NOW, ISSUE, CONTRACTOR,
                "Synthetic Plumbing Co.", 1, InterventionState.SENT);

        assertThat(notify(approved, in(InterventionState.AWAITING_APPROVAL, false))).hasValueSatisfying(request -> {
            assertThat(request.templateKey()).isEqualTo("contractor.request_sent");
            assertThat(request.recipients()).containsExactly(CONTRACTOR);
            assertThat(request.params()).containsOnly(entry("interventionId", INTERVENTION.toString()),
                    entry("areaLabel", "Garage level -1"));
            assertThat(request.sourceEventId()).isEqualTo(SOURCE);
            assertThat(request.aggregateId()).isEqualTo(INTERVENTION);
            assertThat(request.aggregateVersion()).isEqualTo(6);
            assertThat(request.buildingId()).isEqualTo(BUILDING_A);
            assertThat(request.priority()).isEqualTo("normal");
            assertThat(request.type()).isEqualTo("NotificationRequested");
            assertThat(request.notificationId())
                    .isEqualTo(NotificationRequested.notificationIdOf(SOURCE, "contractor.request_sent"));
        });
        assertThat(lookups).as("the event names the contractor").hasValue(0);
    }

    @Test
    void anAreaLabelNotificationWouldRefuseIsLeftOut() {
        InterventionApproved approved = new InterventionApproved(INTERVENTION, 6, BUILDING_A, NOW, ISSUE, CONTRACTOR,
                "Synthetic Plumbing Co.", 1, InterventionState.SENT);

        assertThat(ContractorNotifications.forEvent(approved, SOURCE, in(InterventionState.AWAITING_APPROVAL, false),
                contractor, "x".repeat(121)).orElseThrow().params()).containsOnlyKeys("interventionId");
        assertThat(ContractorNotifications.forEvent(approved, SOURCE, in(InterventionState.AWAITING_APPROVAL, false),
                contractor, "Garage\nlevel -1").orElseThrow().params()).containsOnlyKeys("interventionId");
    }

    @Test
    void changedTermsTellTheContractorOnlyWhenTheEventNamesThem() {
        InterventionTermsChanged named = new InterventionTermsChanged(INTERVENTION, 6, BUILDING_A, NOW, ISSUE, 2, 1,
                "administrator", InterventionState.SENT, Optional.of(CONTRACTOR), InterventionState.AWAITING_APPROVAL);
        InterventionTermsChanged unnamed = new InterventionTermsChanged(INTERVENTION, 6, BUILDING_A, NOW, ISSUE, 2, 1,
                "administrator", InterventionState.AWAITING_APPROVAL, Optional.empty(),
                InterventionState.AWAITING_APPROVAL);

        assertThat(notify(named, in(InterventionState.SENT, true))).hasValueSatisfying(request -> {
            assertThat(request.templateKey()).isEqualTo("contractor.terms_changed");
            assertThat(request.params()).containsOnly(entry("interventionId", INTERVENTION.toString()));
        });
        assertThat(notify(unnamed, in(InterventionState.AWAITING_APPROVAL, false))).isEmpty();
    }

    @Test
    void cancellingABookedVisitTellsTheContractorTheVisitIsOff() {
        InterventionCancellationPending pending = new InterventionCancellationPending(INTERVENTION, 6, BUILDING_A, NOW,
                ISSUE, CancelReason.NO_LONGER_NEEDED, InterventionState.CANCELLATION_PENDING);

        assertThat(notify(pending, in(InterventionState.BOOKED, true)).map(NotificationRequested::templateKey))
                .contains("contractor.booking_cancelled");
        assertThat(notify(cancelled(), in(InterventionState.IN_PROGRESS, true)).map(NotificationRequested::templateKey))
                .contains("contractor.booking_cancelled");
    }

    @Test
    void cancellingARequestBeforeAVisitTellsTheContractorTheRequestIsWithdrawn() {
        for (InterventionState state : new InterventionState[] {InterventionState.SENT,
                InterventionState.SCHEDULING_PENDING, InterventionState.AWAITING_APPROVAL}) {
            assertThat(notify(cancelled(), in(state, true)).map(NotificationRequested::templateKey)).as(state.value())
                    .contains("contractor.request_cancelled");
        }
    }

    @Test
    void aContractorNeverContactedOrAlreadyToldHearsNothingAboutACancellation() {
        assertThat(notify(cancelled(), in(InterventionState.AWAITING_APPROVAL, false))).as("a draft").isEmpty();
        assertThat(notify(cancelled(), in(InterventionState.CANCELLATION_PENDING, true)))
                .as("the calendar finished a cancellation the contractor was told about").isEmpty();
        assertThat(lookups).hasValue(0);
    }

    @Test
    void reworkTellsTheContractor() {
        ReworkRequested rework = new ReworkRequested(INTERVENTION, 6, BUILDING_A, NOW, ISSUE,
                InterventionState.IN_PROGRESS);

        assertThat(notify(rework, in(InterventionState.COMPLETION_REPORTED, true)).map(NotificationRequested::templateKey))
                .contains("contractor.rework_requested");
    }

    @Test
    void aContractorWithoutALoginCannotBeTold() {
        ReworkRequested rework = new ReworkRequested(INTERVENTION, 6, BUILDING_A, NOW, ISSUE,
                InterventionState.IN_PROGRESS);

        assertThat(ContractorNotifications.forEvent(rework, SOURCE, in(InterventionState.COMPLETION_REPORTED, true),
                Optional::empty, null)).isEmpty();
    }

    @Test
    void otherEventsAndTheContractorsOwnAnswersTellTheContractorNothing() {
        ContractorResponded accepted = new ContractorResponded(INTERVENTION, 6, BUILDING_A, NOW, ISSUE,
                ResponseDecision.ACCEPT, 1, InterventionState.SCHEDULING_PENDING);
        BookingConfirmed booked = new BookingConfirmed(INTERVENTION, 7, BUILDING_A, NOW, ISSUE,
                new TimeWindow(NOW.plusSeconds(3600), NOW.plusSeconds(7200)), BookingSource.CALENDAR,
                InterventionState.BOOKED);

        assertThat(notify(accepted, in(InterventionState.SENT, true))).isEmpty();
        assertThat(notify(booked, in(InterventionState.SCHEDULING_PENDING, true))).isEmpty();
    }
}
