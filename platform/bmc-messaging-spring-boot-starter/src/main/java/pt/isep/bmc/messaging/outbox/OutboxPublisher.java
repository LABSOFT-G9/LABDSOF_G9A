package pt.isep.bmc.messaging.outbox;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.amqp.AmqpException;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageBuilder;
import org.springframework.amqp.core.MessageDeliveryMode;
import org.springframework.amqp.rabbit.connection.CorrelationData;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.transaction.support.TransactionTemplate;
import pt.isep.bmc.messaging.MessagingMetrics;

/**
 * Sends pending outbox rows to the exchange (ADR-003, item 1).
 *
 * <p>Each message is persistent and published with {@code mandatory} and a
 * correlated publisher confirm. A row is marked {@code sent} only after a
 * positive confirm with no returned message, because the broker also confirms
 * a message that no queue is bound to.
 *
 * <p>A <b>returned</b> message has no queue, so no consumer and no order to
 * keep (EN-02-07). Its row stays {@code pending} (and in the lag metric), is
 * logged at {@code ERROR} and counted, and is <em>parked</em>: later passes
 * skip it for {@link #RECHECK_AFTER}, then try it again, so it goes out on its
 * own once a queue is bound. The pass goes on with the next rows. Otherwise
 * one event type nobody binds would hold back every later event of the
 * service. Parking is per instance and in memory: a restart tries every row
 * again.
 *
 * <p>A nack, a missing confirm or a broker error leaves the row
 * {@code pending} and ends the pass, so the order of the outbox is kept and the
 * caller can back off.
 *
 * <p>If the process dies after the broker confirmed and before the row is
 * marked, the row is sent again later: delivery is at least once and consumers
 * deduplicate by event ID. Payloads are never logged.
 */
public class OutboxPublisher {

    /** Structured-mode CloudEvents in JSON (CloudEvents JSON format, section 3). */
    public static final String CONTENT_TYPE = "application/cloudevents+json";

    /** How long a returned row is skipped before it is tried again. */
    public static final Duration RECHECK_AFTER = Duration.ofMinutes(5);

    /** At most this many parked rows are excluded from a pass; more are simply tried and returned again. */
    static final int MAX_PARKED = 1_000;

    private static final Logger LOG = LoggerFactory.getLogger(OutboxPublisher.class);

    private final OutboxStore store;
    private final RabbitTemplate rabbit;
    private final TransactionTemplate transaction;
    private final MessagingMetrics metrics;
    private final Clock clock;
    private final String exchange;
    private final int batchSize;
    private final Duration confirmTimeout;
    private final Set<String> notPublishedTypes;
    /** Returned rows and when they were parked. */
    private final Map<String, Instant> parked = new ConcurrentHashMap<>();

    public OutboxPublisher(
            OutboxStore store,
            RabbitTemplate rabbit,
            TransactionTemplate transaction,
            MessagingMetrics metrics,
            Clock clock,
            String exchange,
            int batchSize,
            Duration confirmTimeout,
            Set<String> notPublishedTypes) {
        this.store = store;
        this.rabbit = rabbit;
        this.transaction = transaction;
        this.metrics = metrics;
        this.clock = clock;
        this.exchange = exchange;
        this.batchSize = batchSize;
        this.confirmTimeout = confirmTimeout;
        this.notPublishedTypes = Set.copyOf(notPublishedTypes);
    }

    /**
     * One pass over the outbox: locks up to a batch of pending rows and sends
     * them in order, stopping at the first one that is not confirmed.
     */
    public Pass publishPending() {
        Pass pass = transaction.execute(status -> {
            List<OutboxRow> rows = store.lockPending(batchSize, notPublishedTypes, stillParked());
            int sent = 0;
            for (OutboxRow row : rows) {
                switch (send(row)) {
                    case SENT -> {
                        store.markSent(row.id(), clock.instant());
                        parked.remove(row.id());
                        metrics.published();
                        sent++;
                    }
                    case RETURNED -> {
                        store.recordFailedAttempt(row.id());
                        parked.put(row.id(), clock.instant());
                    }
                    case FAILED -> {
                        store.recordFailedAttempt(row.id());
                        return new Pass(sent, false, false);
                    }
                }
            }
            return new Pass(sent, true, rows.size() == batchSize);
        });
        refreshBacklog();
        return pass;
    }

    /** The parked rows not yet due for another try, at most {@link #MAX_PARKED}; forgets the rest. */
    private Set<String> stillParked() {
        Instant due = clock.instant().minus(RECHECK_AFTER);
        parked.values().removeIf(parkedAt -> !parkedAt.isAfter(due));
        return parked.entrySet().stream()
                .sorted(Map.Entry.<String, Instant>comparingByValue().reversed())
                .limit(MAX_PARKED)
                .map(Map.Entry::getKey)
                .collect(java.util.stream.Collectors.toUnmodifiableSet());
    }

    /** Updates the outbox-lag gauges. */
    public void refreshBacklog() {
        OutboxStore.Backlog backlog = store.backlog(notPublishedTypes, clock.instant());
        metrics.outboxBacklog(backlog.pending(), backlog.oldestAge().toSeconds());
    }

    private enum Outcome { SENT, RETURNED, FAILED }

    private Outcome send(OutboxRow row) {
        Message message = MessageBuilder.withBody(row.payload().getBytes(StandardCharsets.UTF_8))
                .setContentType(CONTENT_TYPE)
                .setContentEncoding(StandardCharsets.UTF_8.name())
                .setDeliveryMode(MessageDeliveryMode.PERSISTENT)
                .setMessageId(row.id())
                .build();
        CorrelationData correlation = new CorrelationData(row.id());
        try {
            rabbit.send(exchange, row.routingKey(), message, correlation);
            CorrelationData.Confirm confirm =
                    correlation.getFuture().get(confirmTimeout.toMillis(), TimeUnit.MILLISECONDS);
            if (correlation.getReturned() != null) {
                metrics.returned();
                LOG.error("Outbox event {} was returned: no queue is bound to routing key {}. Skipped for {}, then "
                        + "tried again; bind a queue, or add its type to not-published-types",
                        row.id(), row.routingKey(), RECHECK_AFTER);
                return Outcome.RETURNED;
            }
            if (!confirm.ack()) {
                metrics.publishFailed();
                LOG.warn("Outbox event {} ({}) was refused by the broker", row.id(), row.routingKey());
                return Outcome.FAILED;
            }
            return Outcome.SENT;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            metrics.publishFailed();
            return Outcome.FAILED;
        } catch (AmqpException | ExecutionException | TimeoutException e) {
            metrics.publishFailed();
            LOG.warn("Outbox event {} ({}) was not confirmed: {}", row.id(), row.routingKey(),
                    e.getClass().getSimpleName());
            return Outcome.FAILED;
        }
    }

    /**
     * Result of one pass.
     *
     * @param sent      rows confirmed and marked sent
     * @param clean     false when a publish failed (refused, not confirmed, broker error): the caller should
     *                  back off. A returned message does not: its row is parked and the pass goes on
     * @param moreLikely true when the batch was full, so more rows probably wait
     */
    public record Pass(int sent, boolean clean, boolean moreLikely) {
    }
}
