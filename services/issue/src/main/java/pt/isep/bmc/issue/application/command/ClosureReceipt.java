package pt.isep.bmc.issue.application.command;

import pt.isep.bmc.issue.domain.issue.ClosureDecision;
import pt.isep.bmc.issue.domain.issue.IssueId;
import pt.isep.bmc.issue.domain.issue.IssueState;

/**
 * The result of a stored closure decision.
 *
 * @param version  the issue's version after the decision ({@code ETag})
 * @param replayed true when an earlier result was returned for a repeated idempotency key
 */
public record ClosureReceipt(IssueId issueId, IssueState state, long version, ClosureDecision decision,
                             boolean replayed) {
}
