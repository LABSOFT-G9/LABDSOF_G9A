package pt.isep.bmc.dispatch.adapters.out.calendar;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import pt.isep.bmc.dispatch.application.port.out.CalendarPort.BookingCall;
import pt.isep.bmc.dispatch.domain.booking.BookingId;
import pt.isep.bmc.dispatch.domain.booking.CalendarReply;
import pt.isep.bmc.dispatch.domain.intervention.TimeWindow;
import tools.jackson.databind.json.JsonMapper;

/**
 * The adapter against a real Google test calendar: the checks of the US-13
 * mapping's section 8 that Google lets us run. Never in CI. Runs only when
 * both variables are set, with a dedicated test calendar shared with the
 * service account, for example:
 *
 * <pre>
 * CALENDAR_GOOGLE_CALENDAR_ID=...@group.calendar.google.com \
 * CALENDAR_GOOGLE_CREDENTIALS_FILE=/path/outside/the/repo/key.json \
 * mvn verify -Dit.test=GoogleCalendarAdapterIT
 * </pre>
 *
 * Each test deletes what it creates; a deleted event keeps its ID taken.
 */
class GoogleCalendarAdapterIT {

    static final String CALENDAR = System.getenv("CALENDAR_GOOGLE_CALENDAR_ID");
    static final String KEY = System.getenv("CALENDAR_GOOGLE_CREDENTIALS_FILE");

    GoogleCalendarAdapter calendar;
    TimeWindow window;

    @BeforeEach
    void connect() {
        assumeTrue(CALENDAR != null && !CALENDAR.isBlank() && KEY != null && !KEY.isBlank(),
                "CALENDAR_GOOGLE_CALENDAR_ID and CALENDAR_GOOGLE_CREDENTIALS_FILE are not set");
        GoogleCalendarProperties google = new GoogleCalendarProperties(CALENDAR, KEY, null);
        calendar = new GoogleCalendarAdapter(google, new CalendarProperties("http://unused", Duration.ofSeconds(5)),
                JsonMapper.builder().build(), new ServiceAccountTokens(google));
        Instant start = Instant.now().plus(30, ChronoUnit.DAYS).truncatedTo(ChronoUnit.HOURS);
        window = new TimeWindow(start, start.plus(3, ChronoUnit.HOURS));
    }

    BookingCall call(BookingId id) {
        return new BookingCall(id, "SIM-CTR-001", window, "0199f2a0-0000-7000-8000-00000000b001",
                "BMC test booking");
    }

    @Test
    void aBookingIsCreatedFoundRepeatedAndCancelledOnce() {
        BookingId id = new BookingId(UUID.randomUUID());
        String eventId = GoogleCalendarAdapter.eventId(id);

        assertThat(calendar.find(id, window)).as("nothing yet").isEqualTo(new CalendarReply.Absent());
        assertThat(calendar.create(call(id))).isEqualTo(new CalendarReply.Booked(eventId));
        assertThat(calendar.create(call(id))).as("a re-send: 409 duplicate, looked up")
                .isEqualTo(new CalendarReply.Unknown());
        assertThat(calendar.find(id, window)).isEqualTo(new CalendarReply.Booked(eventId));
        assertThat(calendar.find(id, new TimeWindow(window.start(), window.end().plus(1, ChronoUnit.HOURS))))
                .isEqualTo(new CalendarReply.Mismatched(eventId));

        assertThat(calendar.cancel(eventId, id)).isEqualTo(new CalendarReply.Cancelled());
        assertThat(calendar.find(id, window)).as("get returns deleted events").isEqualTo(new CalendarReply.Cancelled());
        assertThat(calendar.cancel(eventId, id)).as("410 for a second delete").isEqualTo(new CalendarReply.Cancelled());
        assertThat(calendar.create(call(id))).as("the ID stays taken").isEqualTo(new CalendarReply.Unknown());
    }

    @Test
    void anUnknownEventIsAnUnknownReferenceNotAnAccessFailure() {
        BookingId id = new BookingId(UUID.randomUUID());

        assertThat(calendar.cancel(GoogleCalendarAdapter.eventId(id), id))
                .isEqualTo(new CalendarReply.UnknownReference());
    }
}
