package pt.isep.bmc.dispatch.application;

import static org.assertj.core.api.Assertions.assertThat;
import static pt.isep.bmc.dispatch.application.ApplicationFixtures.*;

import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import pt.isep.bmc.dispatch.adapters.out.calendar.GoogleCalendarStandIn;
import pt.isep.bmc.dispatch.application.command.BookingWorker;
import pt.isep.bmc.dispatch.domain.booking.Booking;
import pt.isep.bmc.dispatch.domain.booking.BookingAction;
import pt.isep.bmc.dispatch.domain.booking.BookingSource;
import pt.isep.bmc.dispatch.domain.booking.BookingState;
import pt.isep.bmc.dispatch.domain.booking.CalendarProvider;
import pt.isep.bmc.dispatch.domain.booking.ManualConfirmation;
import pt.isep.bmc.dispatch.domain.booking.ManualSource;
import pt.isep.bmc.dispatch.domain.intervention.InterventionState;

/**
 * US-08's booking scenarios with the worker and the real Google adapter
 * (US-13), against a local calendar that answers as Google documents. The
 * same scenarios run with the simulator in {@code BookingIT}. Nothing here
 * reaches Google.
 */
class GoogleBookingScenariosTest {

    AgreementFixtures f = new AgreementFixtures();
    GoogleCalendarStandIn google = new GoogleCalendarStandIn();
    BookingWorker worker;

    @BeforeEach
    void agreed() {
        f.sent();
        f.responses.respond(f.accept("accept", 2, 1));
        worker = new BookingWorker(f.ports, f.ports, f.ports, google.port(), f.ports, f.ports, f.clock);
    }

    @AfterEach
    void close() {
        google.close();
    }

    Booking booking() {
        return f.ports.bookings.values().stream().reduce((a, b) -> b).orElseThrow();
    }

    String eventId() {
        return booking().id().toString().replace("-", "");
    }

    /** At millisecond precision, as the services and the worker read the clock. */
    Instant now() {
        return f.clock.instant().truncatedTo(ChronoUnit.MILLIS);
    }

    void runWhenDue() {
        Duration wait = Duration.between(now(), booking().nextAttemptAt().orElseThrow());
        f.clock.advance(wait.isNegative() ? Duration.ZERO : wait);
        assertThat(worker.runDue()).isPositive();
    }

    void store(Booking booking) {
        f.ports.bookings.put(booking.id(), booking);
    }

    @Test
    void anAgreedWindowIsBookedAsOneEvent() {
        runWhenDue();

        assertThat(booking().state()).isEqualTo(BookingState.CONFIRMED);
        assertThat(booking().source()).contains(BookingSource.CALENDAR);
        assertThat(booking().calendar()).contains(CalendarProvider.GOOGLE);
        assertThat(booking().externalRef()).contains(eventId());
        assertThat(f.stored().state()).isEqualTo(InterventionState.BOOKED);
        assertThat(google.statuses()).isEqualTo(Map.of(eventId(), "confirmed"));
    }

    @Test
    void aTimeoutAfterCreationIsConfirmedLaterByALookupNotASecondCreate() {
        google.loseNextAnswer();
        runWhenDue();
        assertThat(booking().state()).isEqualTo(BookingState.UNCERTAIN);
        assertThat(f.stored().state()).isEqualTo(InterventionState.SCHEDULING_PENDING);

        runWhenDue();

        assertThat(booking().state()).isEqualTo(BookingState.CONFIRMED);
        assertThat(google.count("POST")).isEqualTo(1);
        assertThat(google.statuses()).isEqualTo(Map.of(eventId(), "confirmed"));
    }

    @Test
    void aRepeatedCreateAfterACrashLeavesOneEvent() {
        Booking unsent = booking();
        runWhenDue();
        // As if Dispatch had stopped between the call and saving its answer.
        store(unsent);

        runWhenDue();
        assertThat(booking().state()).as("409 duplicate: looked up, not a slot conflict")
                .isEqualTo(BookingState.UNCERTAIN);
        runWhenDue();

        assertThat(booking().state()).isEqualTo(BookingState.CONFIRMED);
        assertThat(google.count("POST")).isEqualTo(2);
        assertThat(google.statuses()).isEqualTo(Map.of(eventId(), "confirmed"));
    }

    @Test
    void anEventFoundAfterAManualConfirmationIsADiscrepancyNotASecondConfirmation() {
        google.loseNextAnswer();
        runWhenDue();
        store(booking().confirmManually(new ManualConfirmation(booking().window(), ManualSource.PHONE,
                "Agreed by phone.", ADMIN_A, now()), now()));

        runWhenDue();

        assertThat(booking().state()).isEqualTo(BookingState.DISCREPANCY);
        assertThat(booking().reasonCode()).contains(Booking.FOUND_AFTER_MANUAL);
        assertThat(booking().source()).as("never shown as synchronised").contains(BookingSource.MANUAL);
        assertThat(google.count("POST")).isEqualTo(1);
    }

    @Test
    void aCancellationWhoseAnswerIsLostIsCheckedAgainAndDeletesTheEventOnce() {
        runWhenDue();
        store(booking().startCancellation(now()).booking());
        google.loseNextAnswer();

        runWhenDue();
        assertThat(booking().action()).as("still pending").contains(BookingAction.CANCEL);
        runWhenDue();

        assertThat(booking().state()).isEqualTo(BookingState.CANCELLED);
        assertThat(google.statuses()).isEqualTo(Map.of(eventId(), "cancelled"));
    }

    @Test
    void revokedAccessNeitherConfirmsNorLosesABooking() {
        google.shared(false);
        for (int i = 0; i < Booking.MAX_ATTEMPTS; i++) {
            runWhenDue();
        }
        assertThat(booking().state()).as("left to the administrator").isEqualTo(BookingState.FAILED);
        assertThat(booking().reasonCode()).contains(Booking.RETRIES_EXHAUSTED);
        assertThat(google.statuses()).isEmpty();
    }

    @Test
    void accessRevokedAfterTheBookingIsNotADiscrepancy() {
        runWhenDue();
        google.shared(false);
        store(booking().requestVerification(now()));

        runWhenDue();

        assertThat(booking().state()).isEqualTo(BookingState.CONFIRMED);
        assertThat(booking().action()).as("checked again later").contains(BookingAction.VERIFY);
    }
}
