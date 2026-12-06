package pt.isep.bmc.dispatch.application;

import static org.assertj.core.api.Assertions.assertThat;
import static pt.isep.bmc.dispatch.application.ApplicationFixtures.*;

import java.time.Duration;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import pt.isep.bmc.dispatch.application.command.BookingWorker;
import pt.isep.bmc.dispatch.application.command.CompletionCommand;
import pt.isep.bmc.dispatch.application.command.ExecutionService;
import pt.isep.bmc.dispatch.application.command.IssueClosure;
import pt.isep.bmc.dispatch.application.command.IssueClosureService;
import pt.isep.bmc.dispatch.application.idempotency.IdempotencyKey;
import pt.isep.bmc.dispatch.domain.booking.BookingState;
import pt.isep.bmc.dispatch.domain.event.InterventionCancellationPending;
import pt.isep.bmc.dispatch.domain.event.InterventionCancelled;
import pt.isep.bmc.dispatch.domain.intervention.CancelReason;
import pt.isep.bmc.dispatch.domain.intervention.Intervention;
import pt.isep.bmc.dispatch.domain.intervention.InterventionState;

/** US-09, technical design 4.3 step 8: Issue's closure ends the issue's intervention, once. */
class IssueClosureServiceTest {

    AgreementFixtures f = new AgreementFixtures();
    FakeCalendar calendar = new FakeCalendar();
    IssueClosureService service = new IssueClosureService(f.ports, f.ports, f.ports, f.ports, f.ports, f.ports, f.ports, f.clock);
    BookingWorker worker = new BookingWorker(f.ports, f.ports, f.ports, calendar, f.ports, f.ports, f.clock);

    /** The closure of the issue the intervention was created for: its next version. */
    IssueClosure closure(IssueClosure.Kind kind) {
        return closure(kind, f.stored().projectedIssueVersion() + 1);
    }

    IssueClosure closure(IssueClosure.Kind kind, long issueVersion) {
        return new IssueClosure(f.issueId, issueVersion, kind, "c-issue");
    }

    @Test
    void aRequestNotYetAgreedIsCancelledWithTheIssuesReason() {
        f.sent();

        assertThat(service.apply(closure(IssueClosure.Kind.CANCELLED))).isEqualTo(1);

        assertThat(f.stored().state()).isEqualTo(InterventionState.CANCELLED);
        assertThat(f.stored().cancelReason()).contains(CancelReason.ISSUE_CANCELLED);
        assertThat(f.ports.outbox.getLast().event()).isInstanceOfSatisfying(InterventionCancelled.class,
                e -> assertThat(e.reasonCode()).isEqualTo(CancelReason.ISSUE_CANCELLED));
        // US-10-03: the contractor who had the request is told it was withdrawn, once.
        assertThat(f.ports.notificationRequests()).extracting(r -> r.templateKey())
                .containsExactly("contractor.request_sent", "contractor.request_cancelled");
        assertThat(service.apply(closure(IssueClosure.Kind.CANCELLED))).as("a repeated event").isZero();
        assertThat(f.ports.notifications).hasSize(2);
    }

    @Test
    void aManualClosureWhileBookedCancelsTheBookingFirst() {
        f.sent();
        f.responses.respond(f.accept("accept", 2, 1));
        worker.runDue();

        service.apply(closure(IssueClosure.Kind.RESOLVED));

        assertThat(f.stored().state()).isEqualTo(InterventionState.CANCELLATION_PENDING);
        assertThat(f.ports.outbox.getLast().event()).isInstanceOfSatisfying(InterventionCancellationPending.class,
                e -> assertThat(e.reasonCode()).isEqualTo(CancelReason.ISSUE_RESOLVED));
        assertThat(f.ports.notificationRequests().getLast().templateKey()).isEqualTo("contractor.booking_cancelled");
        int told = f.ports.notifications.size();
        f.clock.advance(Duration.ofSeconds(1));
        worker.runDue();
        assertThat(f.stored().state()).isEqualTo(InterventionState.CANCELLED);
        assertThat(f.ports.notifications).as("the calendar's cancellation tells nothing new").hasSize(told);
        assertThat(calendar.count("cancel")).isEqualTo(1);
        assertThat(service.apply(closure(IssueClosure.Kind.RESOLVED))).isZero();
    }

    @Test
    void aReportedCompletionIsClosedWithoutAnEvent() {
        f.sent();
        f.responses.respond(f.accept("accept", 2, 1));
        worker.runDue();
        f.clock.advance(Duration.ofHours(1));
        new ExecutionService(f.ports, f.ports, f.ports, f.ports, f.ports, f.ports, f.ports, f.ports, f.ports, f.clock)
                .reportCompletion(new CompletionCommand(CONTRACTOR_LOGIN, new IdempotencyKey("done"), f.interventionId,
                        4, "Replaced the cracked pipe joint.", "2026-11-26T10:30:00Z", null, "c"));
        int events = f.ports.outbox.size();

        service.apply(closure(IssueClosure.Kind.RESOLVED));

        assertThat(f.stored().state()).isEqualTo(InterventionState.CLOSED);
        assertThat(f.ports.outbox).hasSize(events);
        assertThat(f.ports.bookings.values()).singleElement()
                .satisfies(b -> assertThat(b.state()).as("the work was done").isEqualTo(BookingState.CONFIRMED));
    }

    @ParameterizedTest
    @EnumSource(IssueClosure.Kind.class)
    void aClosureFromBeforeTheReopeningLeavesTheNewInterventionAlone(IssueClosure.Kind kind) {
        f.sent();
        Intervention before = f.stored();
        int events = f.ports.outbox.size();

        assertThat(service.apply(closure(kind, before.projectedIssueVersion() - 1))).as("an earlier closure").isZero();
        assertThat(service.apply(closure(kind, before.projectedIssueVersion())))
                .as("a closure never has the version the intervention was created from").isZero();

        assertThat(f.stored()).isEqualTo(before);
        assertThat(f.ports.outbox).hasSize(events);
        assertThat(service.apply(closure(kind))).as("the closure after it").isEqualTo(1);
        assertThat(f.stored().state()).isEqualTo(InterventionState.CANCELLED);
    }

    @Test
    void anIssueWithoutAnActiveInterventionChangesNothing() {
        f.sent();
        f.responses.respond(f.decline("d", 2, 1, "unavailable", null));

        assertThat(service.apply(closure(IssueClosure.Kind.RESOLVED))).isZero();
        assertThat(f.stored().state()).isEqualTo(InterventionState.DECLINED);
    }
}
