package pt.isep.bmc.dispatch.application.port.in;

import pt.isep.bmc.dispatch.application.command.IssueClosure;

/**
 * Applies Issue's {@code IssueResolved} or {@code IssueCancelled} (US-09,
 * technical design 4.3 step 8): the issue's non-terminal intervention, if
 * created before the closure, is closed or cancelled. Called by the consumer of {@code dispatch.inbox}
 * (EN-02-02), and by tests with synthetic events.
 */
public interface ApplyIssueClosureUseCase {

    /** @return how many interventions changed; a repeated event, or one from before a reopening, changes none */
    int apply(IssueClosure closure);
}
