package pt.isep.bmc.dispatch.adapters.out.calendar;

import java.io.IOException;
import java.net.ConnectException;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpConnectTimeoutException;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.nio.charset.StandardCharsets;
import org.slf4j.Logger;
import pt.isep.bmc.dispatch.domain.booking.CalendarReply;

/**
 * What both calendar adapters share: one HTTP call, its answer classified by
 * the adapter, and every network failure classified the same way (technical
 * design 4.5). Nothing failed to send is {@code Unavailable}; anything that
 * may have reached the calendar is {@code Unknown}, so the worker reconciles
 * before re-sending.
 */
final class CalendarCalls {

    private CalendarCalls() {
    }

    interface Classifier {
        CalendarReply classify(HttpResponse<String> response);
    }

    static CalendarReply send(HttpClient http, HttpRequest request, Classifier classifier, Logger log) {
        try {
            return classifier.classify(http.send(request, HttpResponse.BodyHandlers.ofString()));
        } catch (HttpConnectTimeoutException e) {
            // No connection, so nothing was sent: retry, nothing to reconcile.
            return new CalendarReply.Unavailable();
        } catch (HttpTimeoutException e) {
            return new CalendarReply.Unknown();
        } catch (ConnectException e) {
            return new CalendarReply.Unavailable();
        } catch (IOException e) {
            // Refused before sending, or broken after the request may have arrived.
            return e.getCause() instanceof ConnectException ? new CalendarReply.Unavailable() : new CalendarReply.Unknown();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return new CalendarReply.Unknown();
        } catch (RuntimeException e) {
            log.warn("Calendar answer could not be read: {}", e.getClass().getName());
            return new CalendarReply.Unknown();
        }
    }

    /** One path segment or query value, encoded so that a space is {@code %20}. */
    static String encode(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8).replace("+", "%20");
    }
}
