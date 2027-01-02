package pt.isep.bmc.dispatch.adapters.out.calendar;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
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
        calendar = adapter(null, Duration.ofSeconds(5));
        Instant start = Instant.now().plus(30, ChronoUnit.DAYS).truncatedTo(ChronoUnit.HOURS);
        window = new TimeWindow(start, start.plus(3, ChronoUnit.HOURS));
    }

    static GoogleCalendarAdapter adapter(String apiUrl, Duration timeout) {
        GoogleCalendarProperties google = new GoogleCalendarProperties(CALENDAR, KEY, apiUrl);
        return new GoogleCalendarAdapter(google, new CalendarProperties("http://unused", timeout),
                JsonMapper.builder().build(), new ServiceAccountTokens(google));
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

    @Test
    void twoBookingsOfTheSameWindowAreBothAccepted() {
        BookingId first = new BookingId(UUID.randomUUID());
        BookingId second = new BookingId(UUID.randomUUID());
        try {
            assertThat(calendar.create(call(first))).isInstanceOf(CalendarReply.Booked.class);
            assertThat(calendar.create(call(second))).as("Google reports no slot conflict")
                    .isInstanceOf(CalendarReply.Booked.class);
        } finally {
            calendar.cancel(GoogleCalendarAdapter.eventId(first), first);
            calendar.cancel(GoogleCalendarAdapter.eventId(second), second);
        }
    }

    /** A local relay passes the create to Google and holds back Google's answer until the adapter gave up. */
    @Test
    void aCreateWhoseAnswerIsLostIsFoundByItsIdAndNotCreatedTwice() throws Exception {
        BookingId id = new BookingId(UUID.randomUUID());
        CompletableFuture<Integer> googleAnswered = new CompletableFuture<>();
        CountDownLatch gaveUp = new CountDownLatch(1);
        HttpServer relay = HttpServer.create(new InetSocketAddress("localhost", 0), 0);
        relay.createContext("/", exchange -> {
            try (exchange; HttpClient http = HttpClient.newHttpClient()) {
                HttpRequest request = HttpRequest.newBuilder(
                                URI.create("https://www.googleapis.com" + exchange.getRequestURI()))
                        .header("Authorization", exchange.getRequestHeaders().getFirst("Authorization"))
                        .header("Content-Type", "application/json")
                        .POST(HttpRequest.BodyPublishers.ofByteArray(exchange.getRequestBody().readAllBytes()))
                        .build();
                googleAnswered.complete(http.send(request, HttpResponse.BodyHandlers.discarding()).statusCode());
                gaveUp.await(30, TimeUnit.SECONDS);
            } catch (Exception e) {
                googleAnswered.completeExceptionally(e);
            }
        });
        relay.start();
        try {
            GoogleCalendarAdapter impatient = adapter(
                    "http://localhost:" + relay.getAddress().getPort() + "/calendar/v3", Duration.ofMillis(300));

            assertThat(impatient.create(call(id))).isEqualTo(new CalendarReply.Unknown());
            gaveUp.countDown();
            assertThat(googleAnswered.get(30, TimeUnit.SECONDS)).as("Google did create it").isEqualTo(200);

            String eventId = GoogleCalendarAdapter.eventId(id);
            assertThat(calendar.find(id, window)).isEqualTo(new CalendarReply.Booked(eventId));
            assertThat(calendar.create(call(id))).as("a re-send makes no second event")
                    .isEqualTo(new CalendarReply.Unknown());
        } finally {
            gaveUp.countDown();
            relay.stop(0);
            calendar.cancel(GoogleCalendarAdapter.eventId(id), id);
        }
    }
}
