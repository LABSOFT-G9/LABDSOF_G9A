package pt.isep.bmc.dispatch.adapters.out.calendar;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import java.time.Duration;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import pt.isep.bmc.dispatch.application.port.out.CalendarPort.BookingCall;
import pt.isep.bmc.dispatch.domain.booking.BookingId;
import pt.isep.bmc.dispatch.domain.booking.CalendarReply;
import pt.isep.bmc.dispatch.domain.intervention.TimeWindow;
import tools.jackson.databind.json.JsonMapper;

/**
 * The adapter against Google once its access has been taken away: the
 * calendar's share removed, or the key deleted (US-13 mapping, section 8,
 * checks 11 and 12). Never in CI. Runs with the two variables of {@link
 * GoogleCalendarAdapterIT} and {@code CALENDAR_GOOGLE_ACCESS_REMOVED=true}.
 */
class GoogleCalendarRemovedAccessIT {

    static final String CALENDAR = System.getenv("CALENDAR_GOOGLE_CALENDAR_ID");
    static final String KEY = System.getenv("CALENDAR_GOOGLE_CREDENTIALS_FILE");

    @Test
    void everyCallIsUnavailableAndNoBookingLooksMissing() {
        assumeTrue(CALENDAR != null && KEY != null && "true".equals(System.getenv("CALENDAR_GOOGLE_ACCESS_REMOVED")),
                "CALENDAR_GOOGLE_ACCESS_REMOVED is not set");
        GoogleCalendarProperties google = new GoogleCalendarProperties(CALENDAR, KEY, null);
        GoogleCalendarAdapter calendar = new GoogleCalendarAdapter(google,
                new CalendarProperties("http://unused", Duration.ofSeconds(5)), JsonMapper.builder().build(),
                new ServiceAccountTokens(google));
        BookingId id = new BookingId(UUID.randomUUID());
        TimeWindow window = new TimeWindow(Instant.parse("2099-11-05T09:00:00Z"), Instant.parse("2099-11-05T12:00:00Z"));

        assertThat(calendar.create(new BookingCall(id, "SIM-CTR-001", window, "0199f2a0-0000-7000-8000-00000000b001",
                "BMC test booking"))).isEqualTo(new CalendarReply.Unavailable());
        assertThat(calendar.find(id, window)).isEqualTo(new CalendarReply.Unavailable());
        assertThat(calendar.cancel(GoogleCalendarAdapter.eventId(id), id)).isEqualTo(new CalendarReply.Unavailable());
    }
}
