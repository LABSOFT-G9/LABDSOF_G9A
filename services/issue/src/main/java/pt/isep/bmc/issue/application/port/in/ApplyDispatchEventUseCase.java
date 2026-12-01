package pt.isep.bmc.issue.application.port.in;

import pt.isep.bmc.issue.application.command.ApplyDispatchEventCommand;
import pt.isep.bmc.issue.application.command.DispatchEventResult;

/**
 * US-07-03: apply one Dispatch event from {@code issue.inbox} (technical
 * design 3.3). Its listener ({@code adapters/in/messaging/DispatchEventHandler},
 * EN-02-02) acknowledges every result once this returns, but
 * {@link DispatchEventResult#RETRY_LATER}: a failed event is kept for
 * inspection, not retried. On {@code RETRY_LATER} the message goes back to the
 * queue after a pause, and to the dead-letter queue after its redeliveries. It
 * goes back to the queue also when this throws, for example when the database
 * is down; in both cases nothing was stored.
 */
public interface ApplyDispatchEventUseCase {

    DispatchEventResult apply(ApplyDispatchEventCommand command);
}
