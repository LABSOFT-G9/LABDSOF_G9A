package pt.isep.bmc.dispatch.adapters.in.messaging;

import java.time.Clock;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import pt.isep.bmc.dispatch.application.port.in.ApplyIssueClosureUseCase;
import pt.isep.bmc.dispatch.application.port.in.ApplyIssueStateChangedUseCase;
import pt.isep.bmc.dispatch.application.port.in.ApplyMembershipChangeUseCase;
import pt.isep.bmc.messaging.CloudEvent;
import pt.isep.bmc.messaging.inbox.EventHandler;
import pt.isep.bmc.messaging.inbox.RejectEventException;

/**
 * The handlers of {@code dispatch.inbox} (EN-02-02, #78): Issue's events, read
 * by {@link IssueEvents} and applied by version. Each runs in the messaging
 * starter's transaction, after it recorded the event ID, so a repeated
 * delivery never reaches it.
 *
 * <p>A {@code data} that {@link IssueEvents} cannot read can never be applied:
 * it goes to the dead-letter queue, naming the defect, never a value. Any
 * other failure rolls back and the message is delivered again.
 */
public final class IssueEventHandlers {

    private static final Logger LOG = LoggerFactory.getLogger(IssueEventHandlers.class);

    private IssueEventHandlers() {
    }

    /** {@code issue.IssueStateChanged}: the issue projection. */
    public static EventHandler issueStateChanged(ApplyIssueStateChangedUseCase issues, Clock clock) {
        return handler(IssueEvents.ISSUE_STATE_CHANGED,
                event -> issues.apply(IssueEvents.issueStateChanged(event.data(), clock.instant())));
    }

    /** {@code issue.MembershipGranted} or {@code issue.MembershipRevoked}: the membership projection. */
    public static EventHandler membership(String eventType, ApplyMembershipChangeUseCase memberships, Clock clock) {
        return handler(eventType,
                event -> memberships.apply(IssueEvents.membership(eventType, event.data(), clock.instant())));
    }

    /** {@code issue.IssueResolved} or {@code issue.IssueCancelled}: the issue's intervention ends (US-09). */
    public static EventHandler closure(String eventType, ApplyIssueClosureUseCase closures) {
        return handler(eventType,
                event -> closures.apply(IssueEvents.closure(eventType, event.data(), event.aggregateVersion(),
                        event.correlationId())));
    }

    private static EventHandler handler(String eventType, Effect effect) {
        return new EventHandler() {
            @Override
            public String eventType() {
                return eventType;
            }

            @Override
            public void handle(CloudEvent event) {
                Object result;
                try {
                    result = effect.apply(event);
                } catch (IllegalArgumentException e) {
                    // IssueEvents names the field, never its value.
                    throw new RejectEventException(e.getMessage());
                }
                LOG.info("{} {} for correlation {}: {}", event.type(), event.id(), event.correlationId(), result);
            }

            @Override
            public String toString() {
                return "IssueEventHandler[" + eventType + "]";
            }
        };
    }

    @FunctionalInterface
    private interface Effect {
        Object apply(CloudEvent event);
    }
}
