package pt.isep.bmc.issue.adapters.in.messaging;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import pt.isep.bmc.issue.application.command.DispatchEventResult;
import pt.isep.bmc.issue.application.port.in.ApplyDispatchEventUseCase;
import pt.isep.bmc.issue.domain.dispatch.DispatchEventType;
import pt.isep.bmc.issue.domain.shared.ValidationException;
import pt.isep.bmc.messaging.CloudEvent;
import pt.isep.bmc.messaging.inbox.EventHandler;
import tools.jackson.databind.node.JsonNodeFactory;
import tools.jackson.databind.node.ObjectNode;

/**
 * One Dispatch event type on {@code issue.inbox} (US-07-03, #109). Runs in the
 * starter's transaction, after it recorded the event ID.
 *
 * <ul>
 *   <li>A message {@link DispatchEvents} cannot read goes to the dead-letter
 *       queue: retrying cannot fix it.</li>
 *   <li>{@link DispatchEventResult#RETRY_LATER}: the event of a second
 *       intervention arrived before the one that ended the first. Nothing was
 *       written; the message goes back to the queue, and to the dead-letter
 *       queue once its deliveries are used up.</li>
 *   <li>Every other result is final and the message is acknowledged:
 *       {@code FAILED} is kept in {@code dispatch_events} for inspection.</li>
 * </ul>
 */
public final class DispatchEventHandler implements EventHandler {

    private static final Logger LOG = LoggerFactory.getLogger(DispatchEventHandler.class);

    private final DispatchEventType type;
    private final ApplyDispatchEventUseCase events;

    public DispatchEventHandler(DispatchEventType type, ApplyDispatchEventUseCase events) {
        this.type = type;
        this.events = events;
    }

    @Override
    public String eventType() {
        return type.value();
    }

    @Override
    public void handle(CloudEvent event) {
        DispatchEventResult result;
        try {
            result = events.apply(DispatchEvents.parse(envelope(event)));
        } catch (ValidationException e) {
            throw Rejections.of(e);
        }
        if (result == DispatchEventResult.RETRY_LATER) {
            throw new RetryLaterException(event.id());
        }
        if (result == DispatchEventResult.FAILED) {
            LOG.warn("{} {} fits no rule and is kept for inspection (correlation {})", event.type(), event.id(),
                    event.correlationId());
        } else {
            LOG.info("{} {} for correlation {}: {}", event.type(), event.id(), event.correlationId(), result);
        }
    }

    /** The envelope as {@link DispatchEvents} reads it, rebuilt from what the starter already checked. */
    static ObjectNode envelope(CloudEvent event) {
        ObjectNode envelope = JsonNodeFactory.instance.objectNode();
        envelope.put("id", event.id());
        envelope.put("type", event.type());
        envelope.put("source", event.source());
        envelope.put("subject", event.subject());
        envelope.put("time", event.time().toString());
        envelope.put("schemaversion", event.schemaVersion());
        envelope.put("aggregateversion", event.aggregateVersion());
        envelope.put("buildingid", event.buildingId());
        envelope.put("correlationid", event.correlationId());
        envelope.set("data", event.data());
        return envelope;
    }

    /** The event must wait for another; the starter rolls back and returns the message to the queue. */
    static final class RetryLaterException extends RuntimeException {

        private static final long serialVersionUID = 1L;

        RetryLaterException(String eventId) {
            super("event " + eventId + " waits for the end of the issue's active intervention", null, false, false);
        }
    }
}
