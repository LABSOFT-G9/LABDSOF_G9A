package pt.isep.bmc.issue.adapters.in.messaging;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import pt.isep.bmc.issue.application.command.SuggestionResult;
import pt.isep.bmc.issue.application.error.NotFoundException;
import pt.isep.bmc.issue.application.port.in.RecordTriageSuggestionUseCase;
import pt.isep.bmc.issue.domain.shared.ValidationException;
import pt.isep.bmc.messaging.CloudEvent;
import pt.isep.bmc.messaging.inbox.EventHandler;
import pt.isep.bmc.messaging.inbox.RejectEventException;

/**
 * {@code ai-triage.TriageSuggested} on {@code issue.inbox} (US-03-03, #108).
 * Runs in the starter's transaction, after it recorded the event ID.
 *
 * <ul>
 *   <li>A message that does not match the contract, or names an issue that
 *       does not exist, can never be applied: it goes to the dead-letter
 *       queue.</li>
 *   <li>A late suggestion is kept and changes nothing; the message is
 *       acknowledged.</li>
 *   <li>Any other failure (the database, for example) rolls back and the
 *       message is delivered again.</li>
 * </ul>
 */
public final class TriageSuggestedHandler implements EventHandler {

    private static final Logger LOG = LoggerFactory.getLogger(TriageSuggestedHandler.class);

    private final RecordTriageSuggestionUseCase suggestions;

    public TriageSuggestedHandler(RecordTriageSuggestionUseCase suggestions) {
        this.suggestions = suggestions;
    }

    @Override
    public String eventType() {
        return "TriageSuggested";
    }

    @Override
    public void handle(CloudEvent event) {
        SuggestionResult result;
        try {
            result = suggestions.record(TriageSuggestions.parse(event));
        } catch (ValidationException e) {
            throw Rejections.of(e);
        } catch (NotFoundException e) {
            throw new RejectEventException("the issue does not exist");
        }
        LOG.info("TriageSuggested {} for correlation {}: {}", event.id(), event.correlationId(), result);
    }
}
