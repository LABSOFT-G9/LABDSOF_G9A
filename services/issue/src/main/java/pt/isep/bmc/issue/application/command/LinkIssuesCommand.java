package pt.isep.bmc.issue.application.command;

import java.util.Objects;
import java.util.Optional;
import pt.isep.bmc.issue.application.idempotency.IdempotencyKey;
import pt.isep.bmc.issue.domain.issue.IssueId;
import pt.isep.bmc.issue.domain.membership.UserId;

/**
 * An administrator's decision about a possible duplicate, as received (US-05):
 * the fields are unchecked, validated by the domain.
 *
 * @param expectedVersion the version of {@code issueId} the decision was based on ({@code If-Match})
 * @param otherIssueId    the other issue; empty when the request has no ID that can be read
 * @param rawOtherIssueId the same, as received
 * @param otherVersion    the version of the other issue the decision was based on, or {@code null}
 * @param action          {@code confirm}, {@code reject} or {@code undo}
 * @param reason          why; always required
 */
public record LinkIssuesCommand(
        UserId actor,
        IdempotencyKey idempotencyKey,
        IssueId issueId,
        long expectedVersion,
        Optional<IssueId> otherIssueId,
        String rawOtherIssueId,
        Long otherVersion,
        String action,
        String reason) {

    public LinkIssuesCommand {
        Objects.requireNonNull(actor, "actor");
        Objects.requireNonNull(idempotencyKey, "idempotencyKey");
        Objects.requireNonNull(issueId, "issueId");
        Objects.requireNonNull(otherIssueId, "otherIssueId");
    }

    /** The reason may quote a private report, and the rest is unchecked input: never printed. */
    @Override
    public String toString() {
        return "LinkIssuesCommand[issueId=" + issueId + ", expectedVersion=" + expectedVersion + "]";
    }
}
