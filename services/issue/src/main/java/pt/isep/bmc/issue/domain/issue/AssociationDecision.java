package pt.isep.bmc.issue.domain.issue;

import java.time.Instant;
import java.util.Objects;
import java.util.Optional;
import pt.isep.bmc.issue.domain.membership.UserId;

/**
 * An administrator confirmed or rejected that two issues are the same fault,
 * or took that back (US-05). Kept for good, as the audit record of the pair:
 * who, why, when, and the version it produced on each issue. The reason is
 * internal: only the building's administrators see it.
 *
 * @param firstVersion  the version of {@code pair.first()} after the decision
 * @param secondVersion the version of {@code pair.second()} after the decision
 */
public record AssociationDecision(
        IssuePair pair,
        long firstVersion,
        long secondVersion,
        AssociationAction action,
        TriageReason reason,
        UserId decidedBy,
        Instant decidedAt) {

    public AssociationDecision {
        Objects.requireNonNull(pair, "pair");
        Objects.requireNonNull(action, "action");
        Objects.requireNonNull(reason, "reason");
        Objects.requireNonNull(decidedBy, "decidedBy");
        Objects.requireNonNull(decidedAt, "decidedAt");
    }

    /** What is decided about the pair after this decision; empty after an undo. */
    public Optional<AssociationStatus> resultingStatus() {
        return switch (action) {
            case CONFIRM -> Optional.of(AssociationStatus.LINKED);
            case REJECT -> Optional.of(AssociationStatus.REJECTED);
            case UNDO -> Optional.empty();
        };
    }

    /** The version the decision produced on one of the two issues. */
    public long versionOf(IssueId issueId) {
        return issueId.equals(pair.first()) ? firstVersion : secondVersion;
    }

    public IssueId otherThan(IssueId issueId) {
        return issueId.equals(pair.first()) ? pair.second() : pair.first();
    }

    /** The reason may quote a private report: never printed. */
    @Override
    public String toString() {
        return "AssociationDecision[pair=" + pair + ", action=" + action.value() + "]";
    }
}
