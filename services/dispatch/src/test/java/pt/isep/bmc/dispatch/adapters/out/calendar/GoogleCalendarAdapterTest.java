package pt.isep.bmc.dispatch.adapters.out.calendar;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Executors;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import pt.isep.bmc.dispatch.application.port.out.CalendarPort.BookingCall;
import pt.isep.bmc.dispatch.domain.booking.BookingId;
import pt.isep.bmc.dispatch.domain.booking.CalendarReply;
import pt.isep.bmc.dispatch.domain.intervention.TimeWindow;
import tools.jackson.databind.json.JsonMapper;

/**
 * The Google Calendar adapter against a local stand-in that answers as
 * Google's documentation says it does: one test per row of the US-13
 * mapping's answer tables (section 5). Nothing here reaches Google; the live
 * check is {@code GoogleCalendarAdapterIT}.
 */
class GoogleCalendarAdapterTest {

    static final JsonMapper JSON = JsonMapper.builder().build();
    static final String CALENDAR = "bmc-test@group.calendar.google.com";
    static final TimeWindow WINDOW = new TimeWindow(Instant.parse("2099-11-05T09:00:00Z"),
            Instant.parse("2099-11-05T12:00:00Z"));
    static final BookingId ID = new BookingId(UUID.fromString("0199f2a0-1234-7000-8000-00000000ab01"));
    static final String EVENT_ID = "0199f2a012347000800000000000ab01";
    static final String BUILDING = "0199f2a0-0000-7000-8000-00000000b001";

    HttpServer server;
    final Deque<Answer> answers = new ArrayDeque<>();
    final List<Received> received = new ArrayList<>();
    String token = "test-token";
    GoogleCalendarAdapter calendar;

    record Answer(int status, String body, Duration delay) {
    }

    record Received(String method, String path, Map<String, String> query, String authorization, String body) {
    }

    @BeforeEach
    void start() throws IOException {
        server = HttpServer.create(new InetSocketAddress("localhost", 0), 0);
        server.setExecutor(Executors.newCachedThreadPool());
        server.createContext("/", this::handle);
        server.start();
        calendar = adapter("http://localhost:" + server.getAddress().getPort() + "/calendar/v3");
    }

    @AfterEach
    void stop() {
        try {
            server.stop(0);
        } catch (IllegalStateException alreadyStopped) {
            // Stopped by the test.
        }
    }

    GoogleCalendarAdapter adapter(String apiUrl) {
        return new GoogleCalendarAdapter(new GoogleCalendarProperties(CALENDAR, null, apiUrl),
                new CalendarProperties("http://unused", Duration.ofMillis(500)), JSON, () -> {
                    if (token == null) {
                        throw new IOException("revoked");
                    }
                    return token;
                });
    }

    void answer(int status, String body) {
        answers.add(new Answer(status, body, Duration.ZERO));
    }

    void answer(int status, Map<String, ?> body) {
        answer(status, JSON.writeValueAsString(body));
    }

    void error(int status, String reason) {
        answer(status, Map.of("error", Map.of("code", status, "message", "A message never logged",
                "errors", List.of(Map.of("reason", reason)))));
    }

    void hang() {
        answers.add(new Answer(200, "{}", Duration.ofSeconds(2)));
    }

    private synchronized Answer next() {
        return answers.isEmpty() ? new Answer(500, "{}", Duration.ZERO) : answers.poll();
    }

    private void handle(HttpExchange exchange) throws IOException {
        String body = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
        Map<String, String> query = new java.util.LinkedHashMap<>();
        String raw = exchange.getRequestURI().getRawQuery();
        if (raw != null) {
            for (String pair : raw.split("&")) {
                String[] kv = pair.split("=", 2);
                query.put(URLDecoder.decode(kv[0], StandardCharsets.UTF_8),
                        kv.length > 1 ? URLDecoder.decode(kv[1], StandardCharsets.UTF_8) : "");
            }
        }
        synchronized (this) {
            received.add(new Received(exchange.getRequestMethod(), exchange.getRequestURI().getRawPath(), query,
                    exchange.getRequestHeaders().getFirst("Authorization"), body));
        }
        Answer answer = next();
        try {
            Thread.sleep(answer.delay());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        byte[] bytes = answer.body().getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().add("Content-Type", "application/json");
        if (answer.status() == 204) {
            exchange.sendResponseHeaders(204, -1);
        } else {
            exchange.sendResponseHeaders(answer.status(), bytes.length);
            exchange.getResponseBody().write(bytes);
        }
        exchange.close();
    }

    static BookingCall call() {
        return new BookingCall(ID, "SIM-CTR-001", WINDOW, BUILDING, "Plumbing intervention");
    }

    /** An event as Google answers it, with this booking's tag. */
    static Map<String, Object> event(String status, String start, String end) {
        return Map.of("kind", "calendar#event", "id", EVENT_ID, "status", status,
                "start", Map.of("dateTime", start), "end", Map.of("dateTime", end),
                "extendedProperties", Map.of("private", Map.of("bmcBookingId", ID.toString(),
                        "contractorRef", "SIM-CTR-001", "buildingCode", BUILDING)));
    }

    static Map<String, Object> confirmed() {
        return event("confirmed", "2099-11-05T09:00:00Z", "2099-11-05T12:00:00Z");
    }

    static Map<String, Object> list(Map<?, ?>... items) {
        return Map.of("kind", "calendar#events", "items", List.of(items));
    }

    // 4. Requests

    @Test
    void aCreateSendsTheEventWithTheBookingIdAsItsIdAndNothingPrivate() {
        answer(200, confirmed());

        assertThat(calendar.create(call())).isEqualTo(new CalendarReply.Booked(EVENT_ID));

        Received create = received.getFirst();
        assertThat(create.method()).isEqualTo("POST");
        assertThat(create.path()).isEqualTo("/calendar/v3/calendars/bmc-test%40group.calendar.google.com/events");
        assertThat(create.query()).containsExactly(Map.entry("sendUpdates", "none"));
        assertThat(create.authorization()).isEqualTo("Bearer test-token");
        @SuppressWarnings("unchecked")
        Map<String, Object> sent = JSON.readValue(create.body(), Map.class);
        assertThat(sent).containsOnlyKeys("id", "summary", "start", "end", "visibility", "extendedProperties");
        assertThat(sent.get("id")).isEqualTo(EVENT_ID);
        assertThat((String) sent.get("id")).matches("[0-9a-v]{5,1024}");
        assertThat(sent.get("summary")).isEqualTo("Plumbing intervention");
        assertThat(sent.get("start")).isEqualTo(Map.of("dateTime", "2099-11-05T09:00:00Z"));
        assertThat(sent.get("end")).isEqualTo(Map.of("dateTime", "2099-11-05T12:00:00Z"));
        assertThat(sent.get("visibility")).isEqualTo("private");
        assertThat(sent.get("extendedProperties")).isEqualTo(Map.of("private", Map.of("bmcBookingId", ID.toString(),
                "contractorRef", "SIM-CTR-001", "buildingCode", BUILDING)));
    }

    @Test
    void aLookupGetsTheEventByItsIdAndACancellationDeletesItWithoutNotifyingAnyone() {
        answer(200, confirmed());
        answer(204, "");

        calendar.find(ID, WINDOW);
        calendar.cancel(EVENT_ID, ID);

        assertThat(received).extracting(Received::method, Received::path).containsExactly(
                org.assertj.core.groups.Tuple.tuple("GET",
                        "/calendar/v3/calendars/bmc-test%40group.calendar.google.com/events/" + EVENT_ID),
                org.assertj.core.groups.Tuple.tuple("DELETE",
                        "/calendar/v3/calendars/bmc-test%40group.calendar.google.com/events/" + EVENT_ID));
        assertThat(received.getLast().query()).containsExactly(Map.entry("sendUpdates", "none"));
    }

    // 5.1 create

    @Test
    void aConfirmationInAnotherOffsetForTheSameInstantsIsBooked() {
        answer(200, event("confirmed", "2099-11-05T09:00:00+00:00", "2099-11-05T13:00:00+01:00"));

        assertThat(calendar.create(call())).isEqualTo(new CalendarReply.Booked(EVENT_ID));
    }

    @Test
    void aConfirmationThatFailsAnyCheckIsUnknownSoItIsLookedUpBeforeAnyReSend() {
        Map<String, Object> otherWindow = event("confirmed", "2099-11-05T10:00:00Z", "2099-11-05T12:00:00Z");
        Map<String, Object> tentative = event("tentative", "2099-11-05T09:00:00Z", "2099-11-05T12:00:00Z");
        Map<String, Object> untagged = new java.util.HashMap<>(confirmed());
        untagged.remove("extendedProperties");
        Map<String, Object> otherId = new java.util.HashMap<>(confirmed());
        otherId.put("id", "abcdef0123456789");
        for (Map<String, Object> answer : List.of(otherWindow, tentative, untagged, otherId)) {
            answer(200, answer);
            assertThat(calendar.create(call())).as("%s", answer).isEqualTo(new CalendarReply.Unknown());
        }
        answer(200, "not json");
        assertThat(calendar.create(call())).isEqualTo(new CalendarReply.Unknown());
    }

    @Test
    void anExistingIdIsLookedUpNeverTreatedAsASlotConflict() {
        error(409, "duplicate");

        assertThat(calendar.create(call())).isEqualTo(new CalendarReply.Unknown());
    }

    @Test
    void aBackendErrorMayHaveCreatedTheEventSoItIsLookedUp() {
        error(500, "backendError");

        assertThat(calendar.create(call())).isEqualTo(new CalendarReply.Unknown());
    }

    @Test
    void anInvalidRequestIsAContractDefectNeverRetried() {
        error(400, "timeRangeEmpty");

        assertThat(calendar.create(call())).isEqualTo(new CalendarReply.Defect());
    }

    @ParameterizedTest
    @ValueSource(ints = {401, 403, 404, 429})
    void aRefusedCreateIsUnavailableAndRetried(int status) {
        error(status, status == 401 ? "authError" : status == 404 ? "notFound" : "rateLimitExceeded");

        assertThat(calendar.create(call())).isEqualTo(new CalendarReply.Unavailable());
    }

    @Test
    void withoutAnAccessTokenNothingIsSent() {
        token = null;

        assertThat(calendar.create(call())).isEqualTo(new CalendarReply.Unavailable());
        assertThat(calendar.find(ID, WINDOW)).isEqualTo(new CalendarReply.Unavailable());
        assertThat(calendar.cancel(EVENT_ID, ID)).isEqualTo(new CalendarReply.Unavailable());
        assertThat(received).isEmpty();
    }

    @Test
    void aTimeoutAfterSendingIsUnknownAndNoConnectionIsUnavailable() {
        hang();
        assertThat(calendar.create(call())).isEqualTo(new CalendarReply.Unknown());

        server.stop(0);
        assertThat(calendar.create(call())).isEqualTo(new CalendarReply.Unavailable());
    }

    // 5.2 find

    @Test
    void aLookupReadsTheEventForTheRequestedWindowOnly() {
        answer(200, confirmed());
        assertThat(calendar.find(ID, WINDOW)).isEqualTo(new CalendarReply.Booked(EVENT_ID));

        answer(200, event("confirmed", "2099-11-05T10:00:00Z", "2099-11-05T12:00:00Z"));
        assertThat(calendar.find(ID, WINDOW)).as("moved by hand").isEqualTo(new CalendarReply.Mismatched(EVENT_ID));

        Map<String, Object> allDay = new java.util.HashMap<>(confirmed());
        allDay.put("start", Map.of("date", "2099-11-05"));
        allDay.put("end", Map.of("date", "2099-11-06"));
        answer(200, allDay);
        assertThat(calendar.find(ID, WINDOW)).as("no readable window").isEqualTo(new CalendarReply.Mismatched(EVENT_ID));
    }

    @Test
    void aDeletedEventIsCancelledEvenWithOnlyItsId() {
        answer(200, Map.of("id", EVENT_ID, "status", "cancelled"));

        assertThat(calendar.find(ID, WINDOW)).isEqualTo(new CalendarReply.Cancelled());
    }

    @Test
    void aTentativeOrUntaggedEventIsNeverConfirmed() {
        answer(200, event("tentative", "2099-11-05T09:00:00Z", "2099-11-05T12:00:00Z"));
        assertThat(calendar.find(ID, WINDOW)).isEqualTo(new CalendarReply.Unknown());

        Map<String, Object> foreign = new java.util.HashMap<>(confirmed());
        foreign.put("extendedProperties", Map.of("private", Map.of("bmcBookingId", UUID.randomUUID().toString())));
        answer(200, foreign);
        assertThat(calendar.find(ID, WINDOW)).isEqualTo(new CalendarReply.Unknown());
    }

    @Test
    void aMissingEventIsAbsentOnlyOnceTheCalendarIsShownToAnswer() {
        error(404, "notFound");
        answer(200, list());

        assertThat(calendar.find(ID, WINDOW)).isEqualTo(new CalendarReply.Absent());

        Received check = received.getLast();
        assertThat(check.method()).isEqualTo("GET");
        assertThat(check.path()).isEqualTo("/calendar/v3/calendars/bmc-test%40group.calendar.google.com/events");
        assertThat(check.query()).containsEntry("privateExtendedProperty", "bmcBookingId=" + ID)
                .containsEntry("showDeleted", "true");
    }

    @Test
    void theAccessCheckReadsTheBookingWhenTheListHoldsIt() {
        error(404, "notFound");
        answer(200, list(confirmed()));

        assertThat(calendar.find(ID, WINDOW)).isEqualTo(new CalendarReply.Booked(EVENT_ID));
    }

    @Test
    void revokedAccessNeverLooksLikeAMissingBooking() {
        error(404, "notFound");
        error(404, "notFound");

        assertThat(calendar.find(ID, WINDOW)).isEqualTo(new CalendarReply.Unavailable());
    }

    @Test
    void aLookupThatIsRefusedOrFailsIsRetried() {
        for (int status : new int[] {401, 403, 429, 500, 503}) {
            error(status, "backendError");
            assertThat(calendar.find(ID, WINDOW)).as("%d", status).isEqualTo(new CalendarReply.Unavailable());
        }
        error(410, "deleted");
        assertThat(calendar.find(ID, WINDOW)).isEqualTo(new CalendarReply.Cancelled());
        hang();
        assertThat(calendar.find(ID, WINDOW)).isEqualTo(new CalendarReply.Unknown());
    }

    // 5.3 cancel

    @Test
    void aDeletionOrAnEarlierOneIsACancellation() {
        answer(204, "");
        assertThat(calendar.cancel(EVENT_ID, ID)).isEqualTo(new CalendarReply.Cancelled());

        error(410, "deleted");
        assertThat(calendar.cancel(EVENT_ID, ID)).isEqualTo(new CalendarReply.Cancelled());
    }

    @Test
    void anUnknownEventIsAnUnknownReferenceOnlyOnceTheCalendarIsShownToAnswer() {
        error(404, "notFound");
        answer(200, list());
        assertThat(calendar.cancel(EVENT_ID, ID)).isEqualTo(new CalendarReply.UnknownReference());

        error(404, "notFound");
        error(403, "forbidden");
        assertThat(calendar.cancel(EVENT_ID, ID)).isEqualTo(new CalendarReply.Unavailable());
    }

    @Test
    void aCancellationGoogleRefusesAsInvalidIsADefectAndOtherFailuresAreRetried() {
        error(400, "badRequest");
        assertThat(calendar.cancel(EVENT_ID, ID)).isEqualTo(new CalendarReply.Defect());

        for (int status : new int[] {401, 403, 429, 500}) {
            error(status, "backendError");
            assertThat(calendar.cancel(EVENT_ID, ID)).as("%d", status).isEqualTo(new CalendarReply.Unavailable());
        }
        hang();
        assertThat(calendar.cancel(EVENT_ID, ID)).isEqualTo(new CalendarReply.Unknown());
    }

    // Configuration

    @Test
    void googleWithoutACalendarOrAKeyFailsAtStartUp() {
        assertThatThrownBy(() -> new GoogleCalendarProperties(" ", "/run/secrets/key.json", null).requiredCalendarId())
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("CALENDAR_GOOGLE_CALENDAR_ID");
        assertThatThrownBy(() -> new GoogleCalendarProperties(CALENDAR, null, null).requiredCredentialsFile())
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("CALENDAR_GOOGLE_CREDENTIALS_FILE");
        assertThat(new GoogleCalendarProperties(CALENDAR, null, null).apiUrl())
                .isEqualTo("https://www.googleapis.com/calendar/v3");
    }
}
