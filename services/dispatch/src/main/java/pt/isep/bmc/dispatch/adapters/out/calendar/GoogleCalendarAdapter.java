package pt.isep.bmc.dispatch.adapters.out.calendar;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import pt.isep.bmc.dispatch.application.port.out.CalendarPort;
import pt.isep.bmc.dispatch.domain.booking.BookingId;
import pt.isep.bmc.dispatch.domain.booking.CalendarProvider;
import pt.isep.bmc.dispatch.domain.booking.CalendarReply;
import pt.isep.bmc.dispatch.domain.intervention.TimeWindow;
import tools.jackson.databind.json.JsonMapper;

/**
 * {@link CalendarPort} over Google Calendar API v3 (ADR-006, US-13), as
 * {@code documents/adr/US-13-google-calendar-mapping.md} proposes it. The booking ID, without hyphens, is the event ID, so a
 * re-send can never make a second event with a new ID; a private extended
 * property {@code bmcBookingId} is the echo the simulator's {@code requestId}
 * gives. Every Google answer is classified into the replies the booking
 * worker already applies, never thrown.
 *
 * <p>Google's {@code 404} also covers a calendar the service account can no
 * longer reach, so before a {@code 404} counts as "no such event" the
 * adapter checks that the calendar answers, with a list filtered on this
 * booking's own tag: revoked access never looks like a missing booking, and
 * the adapter never reads unrelated events. Nothing of a request or answer
 * body is logged: only the operation, the status and Google's reason.
 */
@Component
@ConditionalOnProperty(name = "bmc.calendar.provider", havingValue = "google")
class GoogleCalendarAdapter implements CalendarPort {

    static final String BOOKING_ID = "bmcBookingId";
    static final String CONTRACTOR_REF = "contractorRef";
    static final String BUILDING_CODE = "buildingCode";

    private static final Logger log = LoggerFactory.getLogger(GoogleCalendarAdapter.class);
    private static final JsonMapper ERRORS = JsonMapper.builder().build();
    private static final List<String> RATE_LIMITS = List.of("rateLimitExceeded", "userRateLimitExceeded",
            "quotaExceeded");

    private final String events;
    private final CalendarProperties calendar;
    private final JsonMapper json;
    private final AccessTokens tokens;
    private final HttpClient http;

    GoogleCalendarAdapter(GoogleCalendarProperties google, CalendarProperties calendar, JsonMapper json,
            AccessTokens tokens) {
        this.events = google.apiUrl() + "/calendars/" + CalendarCalls.encode(google.requiredCalendarId()) + "/events";
        this.calendar = calendar;
        this.json = json;
        this.tokens = tokens;
        this.http = HttpClient.newBuilder().connectTimeout(calendar.timeout()).build();
    }

    /** The event ID for a booking: its UUID in lowercase hex, which is base32hex (E87). */
    static String eventId(BookingId id) {
        return id.value().toString().replace("-", "");
    }

    @Override
    public CalendarProvider provider() {
        return CalendarProvider.GOOGLE;
    }

    @Override
    public CalendarReply create(BookingCall call) {
        String eventId = eventId(call.id());
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("id", eventId);
        body.put("summary", call.summary());
        body.put("start", Map.of("dateTime", time(call.window().start())));
        body.put("end", Map.of("dateTime", time(call.window().end())));
        body.put("visibility", "private");
        body.put("extendedProperties", Map.of("private", Map.of(
                BOOKING_ID, call.id().toString(),
                CONTRACTOR_REF, call.contractorRef(),
                BUILDING_CODE, call.buildingCode())));
        return exchange("create", URI.create(events + "?sendUpdates=none"),
                request -> request.header("Content-Type", "application/json")
                        .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body))),
                response -> switch (response.statusCode()) {
                    case 200 -> event(response.body())
                            .filter(e -> e.isOurs(call.id()) && e.confirmed()
                                    && e.window().equals(Optional.of(call.window())))
                            .<CalendarReply>map(e -> new CalendarReply.Booked(eventId))
                            .orElse(new CalendarReply.Unknown());
                    case 400 -> defect("create", response);
                    // Refused before any effect: revoked or expired access, no permission, no such calendar,
                    // a rate limit. A retried create that did reach Google answers 409, then a lookup follows.
                    case 401, 403, 404, 429 -> refused("create", response);
                    // 409 duplicate: an event with this ID exists, most likely an earlier create of ours; and
                    // nothing says a 5xx created nothing. Either way, look it up before any re-send.
                    default -> unknown("create", response);
                });
    }

    @Override
    public CalendarReply find(BookingId id, TimeWindow requested) {
        return exchange("find", URI.create(events + "/" + eventId(id)), HttpRequest.Builder::GET,
                response -> switch (response.statusCode()) {
                    case 200 -> event(response.body()).map(e -> reply(e, id, requested))
                            .orElse(new CalendarReply.Unknown());
                    case 404 -> lookUpByTag(id, requested, Optional.empty());
                    case 410 -> new CalendarReply.Cancelled();
                    case 401, 403, 429 -> refused("find", response);
                    default -> response.statusCode() >= 500 ? refused("find", response) : unknown("find", response);
                });
    }

    @Override
    public CalendarReply cancel(String externalRef, BookingId id) {
        return exchange("cancel", URI.create(events + "/" + CalendarCalls.encode(externalRef) + "?sendUpdates=none"),
                HttpRequest.Builder::DELETE,
                response -> switch (response.statusCode()) {
                    case 200, 204 -> new CalendarReply.Cancelled();
                    // Already deleted: "no further action is necessary" (E92).
                    case 410 -> new CalendarReply.Cancelled();
                    case 404 -> lookUpByTag(id, null, Optional.of(new CalendarReply.UnknownReference()));
                    case 400 -> defect("cancel", response);
                    case 401, 403, 429 -> refused("cancel", response);
                    default -> response.statusCode() >= 500 ? refused("cancel", response) : unknown("cancel", response);
                });
    }

    /**
     * After a {@code 404}: the events tagged with this booking, deleted ones
     * included. A {@code 200} proves the calendar answers. For a lookup, the
     * reply is then what the list holds; for a cancellation, {@code
     * whenReachable}. Anything else is {@code Unavailable}.
     */
    private CalendarReply lookUpByTag(BookingId id, TimeWindow requested, Optional<CalendarReply> whenReachable) {
        URI uri = URI.create(events + "?privateExtendedProperty=" + CalendarCalls.encode(BOOKING_ID + "=" + id)
                + "&showDeleted=true&maxResults=10");
        return exchange("access check", uri, HttpRequest.Builder::GET, response -> {
            if (response.statusCode() != 200) {
                log.error("Calendar access check failed ({}{}): the calendar may not be shared with the service"
                        + " account any more", response.statusCode(), reason(response));
                return new CalendarReply.Unavailable();
            }
            if (whenReachable.isPresent()) {
                return whenReachable.get();
            }
            return items(response.body()).map(items -> {
                if (items.isEmpty()) {
                    return (CalendarReply) new CalendarReply.Absent();
                }
                String eventId = eventId(id);
                return items.stream().map(GoogleCalendarAdapter::answer).flatMap(Optional::stream)
                        .filter(e -> eventId.equals(e.id()))
                        .findFirst()
                        .map(e -> reply(e, id, requested))
                        // Tagged with this booking, but under another event ID: not ours to confirm.
                        .orElse(new CalendarReply.Unknown());
            }).orElse(new CalendarReply.Unknown());
        });
    }

    /** One event, as the lookup reads it (US-13 mapping, 5.2). */
    private static CalendarReply reply(Event event, BookingId id, TimeWindow requested) {
        if (!eventId(id).equals(event.id())) {
            return new CalendarReply.Unknown();
        }
        if ("cancelled".equals(event.status())) {
            // "Deleted events are only guaranteed to have the id field populated" (E91): no echo to check.
            return new CalendarReply.Cancelled();
        }
        if (!event.isOurs(id)) {
            log.error("Calendar event {} does not carry this booking's tag: not confirmed", event.id());
            return new CalendarReply.Unknown();
        }
        if (!event.confirmed()) {
            return new CalendarReply.Unknown();
        }
        return event.window().equals(Optional.of(requested))
                ? new CalendarReply.Booked(event.id())
                : new CalendarReply.Mismatched(event.id());
    }

    private interface RequestShape {
        HttpRequest.Builder shape(HttpRequest.Builder request);
    }

    private CalendarReply exchange(String operation, URI uri, RequestShape shape, CalendarCalls.Classifier classifier) {
        String token;
        try {
            token = tokens.current();
        } catch (IOException | RuntimeException e) {
            // Nothing was sent: retried with backoff, then failed for manual action (US-08).
            log.error("No Google access token for a calendar {}: {}", operation, e.getClass().getName());
            return new CalendarReply.Unavailable();
        }
        HttpRequest request = shape.shape(HttpRequest.newBuilder(uri)
                        .timeout(calendar.timeout())
                        .header("Authorization", "Bearer " + token))
                .build();
        return CalendarCalls.send(http, request, classifier, log);
    }

    /** {@code 400}: Dispatch sent something Google will never accept. Alerted through the log; never retried. */
    private static CalendarReply defect(String operation, HttpResponse<String> response) {
        log.error("Calendar refused a {} as invalid (400{}): contract defect", operation, reason(response));
        return new CalendarReply.Defect();
    }

    private static CalendarReply refused(String operation, HttpResponse<String> response) {
        int status = response.statusCode();
        String reason = reason(response);
        // A 403 is also a rate or usage limit (E92): that one is retried, not an access problem.
        boolean limit = status == 429 || RATE_LIMITS.stream().anyMatch(r -> reason.equals(", " + r));
        if (!limit && (status == 401 || status == 403 || status == 404)) {
            log.error("Calendar refused a {} ({}{}): check the service account's key and the calendar's share",
                    operation, status, reason);
        } else {
            log.warn("Calendar {} not answered ({}{}): retried later", operation, status, reason);
        }
        return new CalendarReply.Unavailable();
    }

    private static CalendarReply unknown(String operation, HttpResponse<String> response) {
        log.warn("Calendar {} answered {}{}: looked up before any re-send", operation, response.statusCode(),
                reason(response));
        return new CalendarReply.Unknown();
    }

    /** Google's error reason, such as {@code duplicate} or {@code rateLimitExceeded}; never the message. */
    private static String reason(HttpResponse<String> response) {
        try {
            Object error = ERRORS.readValue(response.body(), Map.class).get("error");
            if (error instanceof Map<?, ?> e && e.get("errors") instanceof List<?> errors && !errors.isEmpty()
                    && errors.getFirst() instanceof Map<?, ?> first && first.get("reason") instanceof String reason
                    && reason.matches("[A-Za-z]{1,64}")) {
                return ", " + reason;
            }
        } catch (RuntimeException e) {
            // No reason to report.
        }
        return "";
    }

    /** One event, as Google answers it. */
    private record Event(String id, String status, Optional<String> bookingId, Optional<TimeWindow> window) {

        boolean confirmed() {
            return "confirmed".equals(status);
        }

        boolean isOurs(BookingId booking) {
            return eventId(booking).equals(id) && bookingId.equals(Optional.of(booking.toString()));
        }
    }

    private Optional<Event> event(String body) {
        try {
            return answer(json.readValue(body, Map.class));
        } catch (RuntimeException e) {
            return Optional.empty();
        }
    }

    @SuppressWarnings("unchecked")
    private Optional<List<Object>> items(String body) {
        try {
            Map<String, Object> list = json.readValue(body, Map.class);
            Object items = list.getOrDefault("items", List.of());
            return items instanceof List<?> l ? Optional.of((List<Object>) l) : Optional.empty();
        } catch (RuntimeException e) {
            return Optional.empty();
        }
    }

    private static Optional<Event> answer(Object raw) {
        if (!(raw instanceof Map<?, ?> map) || !(map.get("id") instanceof String id)) {
            return Optional.empty();
        }
        Optional<String> bookingId = Optional.empty();
        if (map.get("extendedProperties") instanceof Map<?, ?> properties
                && properties.get("private") instanceof Map<?, ?> own
                && own.get(BOOKING_ID) instanceof String tag) {
            bookingId = Optional.of(tag);
        }
        return Optional.of(new Event(id, map.get("status") instanceof String s ? s : null, bookingId,
                window(map.get("start"), map.get("end"))));
    }

    /** A timed window, compared as instants whatever offset Google answers in; an all-day event has none. */
    private static Optional<TimeWindow> window(Object start, Object end) {
        if (start instanceof Map<?, ?> s && s.get("dateTime") instanceof String from
                && end instanceof Map<?, ?> e && e.get("dateTime") instanceof String to) {
            try {
                Instant a = OffsetDateTime.parse(from).toInstant();
                Instant b = OffsetDateTime.parse(to).toInstant();
                return b.isAfter(a) ? Optional.of(new TimeWindow(a, b)) : Optional.empty();
            } catch (RuntimeException ex) {
                return Optional.empty();
            }
        }
        return Optional.empty();
    }

    private static String time(Instant instant) {
        return DateTimeFormatter.ISO_INSTANT.format(Objects.requireNonNull(instant));
    }
}
