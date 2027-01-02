package pt.isep.bmc.dispatch.adapters.out.calendar;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import pt.isep.bmc.dispatch.application.port.out.CalendarPort;
import tools.jackson.databind.json.JsonMapper;

/**
 * A local calendar that keeps events and answers as Google's documentation
 * says (US-13 mapping, section 5): an ID stays taken after a deletion, a
 * deleted event is still returned as {@code cancelled}, and a second deletion
 * is {@code 410}. It is not Google: what it shows is how Dispatch behaves if
 * Google answers as documented.
 */
public final class GoogleCalendarStandIn implements AutoCloseable {

    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final Duration TIMEOUT = Duration.ofMillis(500);

    private final HttpServer server;
    private final ExecutorService executor = Executors.newCachedThreadPool();
    private final Map<String, Map<String, Object>> events = new LinkedHashMap<>();
    private final List<String> requests = new ArrayList<>();
    private boolean loseNextAnswer;
    private boolean shared = true;

    public GoogleCalendarStandIn() {
        try {
            server = HttpServer.create(new InetSocketAddress("localhost", 0), 0);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        server.setExecutor(executor);
        server.createContext("/calendar/v3/calendars/", this::handle);
        server.start();
    }

    /** The real Google adapter, pointed at this calendar. */
    public CalendarPort port() {
        return new GoogleCalendarAdapter(
                new GoogleCalendarProperties("bmc-test@group.calendar.google.com", null,
                        "http://localhost:" + server.getAddress().getPort() + "/calendar/v3"),
                new CalendarProperties("http://unused", TIMEOUT), JSON, () -> "test-token");
    }

    /** The next request is carried out, but its answer comes after the adapter stopped waiting. */
    public synchronized void loseNextAnswer() {
        loseNextAnswer = true;
    }

    /** Whether the calendar is shared with the service account; if not, everything is {@code 404}. */
    public synchronized void shared(boolean value) {
        shared = value;
    }

    /** Each event's status by its ID, deleted ones included. */
    public synchronized Map<String, String> statuses() {
        Map<String, String> statuses = new LinkedHashMap<>();
        events.forEach((id, event) -> statuses.put(id, (String) event.get("status")));
        return statuses;
    }

    public synchronized long count(String method) {
        return requests.stream().filter(method::equals).count();
    }

    @Override
    public void close() {
        server.stop(0);
        executor.shutdownNow();
    }

    private record Answer(int status, Object body) {
    }

    private void handle(HttpExchange exchange) throws IOException {
        String body = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
        Answer answer;
        boolean late;
        synchronized (this) {
            requests.add(exchange.getRequestMethod());
            answer = answer(exchange, body);
            late = loseNextAnswer;
            loseNextAnswer = false;
        }
        if (late) {
            try {
                Thread.sleep(TIMEOUT.multipliedBy(2));
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }
        byte[] bytes = answer.body() == null ? new byte[0] : JSON.writeValueAsBytes(answer.body());
        exchange.getResponseHeaders().add("Content-Type", "application/json");
        exchange.sendResponseHeaders(answer.status(), bytes.length == 0 ? -1 : bytes.length);
        exchange.getResponseBody().write(bytes);
        exchange.close();
    }

    private Answer answer(HttpExchange exchange, String body) {
        if (!shared) {
            return error(404, "notFound");
        }
        String path = exchange.getRequestURI().getPath();
        String id = path.endsWith("/events") ? null : path.substring(path.lastIndexOf('/') + 1);
        return switch (exchange.getRequestMethod()) {
            case "POST" -> insert(body);
            case "DELETE" -> delete(id);
            default -> id == null ? list(exchange.getRequestURI().getRawQuery()) : get(id);
        };
    }

    private Answer insert(String body) {
        @SuppressWarnings("unchecked")
        Map<String, Object> event = JSON.readValue(body, LinkedHashMap.class);
        String id = (String) event.get("id");
        if (events.containsKey(id)) {
            return error(409, "duplicate");
        }
        event.put("status", "confirmed");
        events.put(id, event);
        return new Answer(200, event);
    }

    private Answer get(String id) {
        return events.containsKey(id) ? new Answer(200, events.get(id)) : error(404, "notFound");
    }

    private Answer delete(String id) {
        Map<String, Object> event = events.get(id);
        if (event == null) {
            return error(404, "notFound");
        }
        if ("cancelled".equals(event.put("status", "cancelled"))) {
            return error(410, "deleted");
        }
        return new Answer(204, null);
    }

    private Answer list(String rawQuery) {
        String tag = "";
        for (String pair : rawQuery.split("&")) {
            if (pair.startsWith("privateExtendedProperty=")) {
                tag = URLDecoder.decode(pair.substring(pair.indexOf('=') + 1), StandardCharsets.UTF_8);
            }
        }
        String wanted = tag;
        return new Answer(200, Map.of("items", events.values().stream()
                .filter(event -> wanted.equals("bmcBookingId=" + bookingId(event))).toList()));
    }

    private static Object bookingId(Map<String, Object> event) {
        return ((Map<?, ?>) ((Map<?, ?>) event.get("extendedProperties")).get("private")).get("bmcBookingId");
    }

    private static Answer error(int status, String reason) {
        return new Answer(status, Map.of("error", Map.of("code", status, "errors", List.of(Map.of("reason", reason)))));
    }
}
