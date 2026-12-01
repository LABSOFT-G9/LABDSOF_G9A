package pt.isep.bmc.notification.adapters.in.messaging;

import pt.isep.bmc.messaging.CloudEvent;
import pt.isep.bmc.messaging.inbox.EventHandler;
import pt.isep.bmc.messaging.inbox.RejectEventException;

/**
 * {@code NotificationRequested} on {@code notification.inbox} (EN-02-02, #78),
 * from Issue or Dispatch: hands the event to {@link NotificationRequestedHandler}
 * and turns its outcome into what the messaging starter does with the message.
 *
 * <ul>
 *   <li>{@code DELIVERED}, {@code DUPLICATE}: acknowledged.</li>
 *   <li>{@code REJECTED}, {@code EXHAUSTED}: to the dead-letter queue, without
 *       another delivery. The handler already logged why and retried what a
 *       retry could fix.</li>
 *   <li>{@code INTERRUPTED} (the service is stopping): back to the queue, so it
 *       is delivered again after the restart.</li>
 * </ul>
 */
public final class NotificationRequestedListener implements EventHandler {

    private final NotificationRequestedHandler handler;

    public NotificationRequestedListener(NotificationRequestedHandler handler) {
        this.handler = handler;
    }

    @Override
    public String eventType() {
        return "NotificationRequested";
    }

    @Override
    public void handle(CloudEvent event) {
        NotificationRequestedHandler.Outcome outcome =
                handler.handle(new EventEnvelope(event.id(), event.correlationId()), event.data());
        switch (outcome) {
            case DELIVERED, DUPLICATE -> {
            }
            case REJECTED -> throw new RejectEventException("the request does not match the contract");
            case EXHAUSTED -> throw new RejectEventException("the request could not be stored");
            case INTERRUPTED -> throw new InterruptedDelivery(event.id());
        }
    }

    /** The service is stopping: the starter rolls back and returns the message to the queue. */
    static final class InterruptedDelivery extends RuntimeException {

        private static final long serialVersionUID = 1L;

        InterruptedDelivery(String eventId) {
            super("event " + eventId + " was interrupted and goes back to the queue", null, false, false);
        }
    }
}
