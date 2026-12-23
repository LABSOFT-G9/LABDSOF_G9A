package pt.isep.bmc.issue.application.port.in;

import pt.isep.bmc.issue.application.command.CloseIssueCommand;
import pt.isep.bmc.issue.application.command.ClosureReceipt;

/**
 * {@code POST /issues/{id}/closure}, {@code /cancellation} and
 * {@code /reopening} (technical design 3.1 and 4.2, US-09-02).
 */
public interface CloseIssueUseCase {

    /**
     * Resolves, cancels or reopens an issue, as {@link CloseIssueCommand#action()}
     * says. The same idempotency key and request return the original receipt
     * with no new effect.
     */
    ClosureReceipt decide(CloseIssueCommand command);
}
