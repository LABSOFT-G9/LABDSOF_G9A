package pt.isep.bmc.issue.domain.issue;

import java.time.Instant;
import java.util.Objects;
import java.util.Optional;
import pt.isep.bmc.issue.domain.membership.UserId;

/**
 * An administrator resolved, cancelled or reopened an issue (US-09-02). Kept
 * for good, like a triage decision: the actor, the reason and the version it
 * produced. The reason is internal: only the building's administrators see it,
 * and no event carries it.
 *
 * @param kind       on a resolution only
 * @param reasonCode on a reopening only
 * @param reason     required, except on a validated resolution
 */
public record ClosureDecision(
        IssueId issueId,
        ClosureAction action,
        Optional<ResolutionKind> kind,
        Optional<ReopenReason> reasonCode,
        Optional<TriageReason> reason,
        UserId decidedBy,
        long resultingVersion,
        Instant decidedAt) {

    public ClosureDecision {
        Objects.requireNonNull(issueId, "issueId");
        Objects.requireNonNull(action, "action");
        Objects.requireNonNull(kind, "kind");
        Objects.requireNonNull(reasonCode, "reasonCode");
        Objects.requireNonNull(reason, "reason");
        Objects.requireNonNull(decidedBy, "decidedBy");
        Objects.requireNonNull(decidedAt, "decidedAt");
        if (kind.isPresent() != (action == ClosureAction.RESOLVED)) {
            throw new IllegalArgumentException("a resolution, and only a resolution, has a kind");
        }
        if (reasonCode.isPresent() != (action == ClosureAction.REOPENED)) {
            throw new IllegalArgumentException("a reopening, and only a reopening, has a reason code");
        }
        if (reason.isEmpty() && kind.filter(ResolutionKind.VALIDATED::equals).isEmpty()) {
            throw new IllegalArgumentException("only a validated resolution may have no reason");
        }
    }

    /** The state the decision left the issue in. */
    public IssueState resultingState() {
        return switch (action) {
            case RESOLVED -> IssueState.RESOLVED;
            case CANCELLED -> IssueState.CANCELLED;
            case REOPENED -> IssueState.IN_TRIAGE;
        };
    }

    /** The reason may quote a private report: never printed. */
    @Override
    public String toString() {
        return "ClosureDecision[issueId=" + issueId + ", action=" + action.value() + ", resultingVersion="
                + resultingVersion + "]";
    }
}
