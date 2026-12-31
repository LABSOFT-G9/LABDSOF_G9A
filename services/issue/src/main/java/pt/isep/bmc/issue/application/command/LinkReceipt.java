package pt.isep.bmc.issue.application.command;

import java.util.Optional;
import pt.isep.bmc.issue.domain.issue.AssociationDecision;
import pt.isep.bmc.issue.domain.issue.AssociationStatus;
import pt.isep.bmc.issue.domain.issue.IssueId;

/**
 * The result of a stored decision about two issues, seen from the one it was
 * made on.
 *
 * @param version      that issue's version after the decision ({@code ETag})
 * @param otherVersion the other issue's version after the decision
 * @param status       what holds for the pair after it; empty after an undo
 * @param replayed     true when an earlier result was returned for a repeated idempotency key
 */
public record LinkReceipt(IssueId issueId, long version, IssueId otherIssueId, long otherVersion,
                          Optional<AssociationStatus> status, boolean replayed) {

    static LinkReceipt of(IssueId issueId, AssociationDecision decision, boolean replayed) {
        IssueId other = decision.otherThan(issueId);
        return new LinkReceipt(issueId, decision.versionOf(issueId), other, decision.versionOf(other),
                decision.resultingStatus(), replayed);
    }
}
