package pt.isep.bmc.dispatch.application.command;

import java.util.Objects;
import pt.isep.bmc.dispatch.domain.shared.IssueId;

/**
 * Issue closed an issue: {@code IssueResolved} (validated or manual) or
 * {@code IssueCancelled}. The event's {@code activeInterventionId} is not
 * needed: the issue's non-terminal intervention is ended, if it was created
 * before the closure.
 *
 * @param issueVersion the issue's version after the closure (the event's
 *                     {@code aggregateversion}); a later intervention, of the
 *                     reopened issue, has a newer one
 */
public record IssueClosure(IssueId issueId, long issueVersion, Kind kind, String correlationId) {

    public enum Kind {
        RESOLVED,
        CANCELLED
    }

    public IssueClosure {
        Objects.requireNonNull(issueId, "issueId");
        Objects.requireNonNull(kind, "kind");
        Objects.requireNonNull(correlationId, "correlationId");
        if (issueVersion < 1) {
            throw new IllegalArgumentException("issue version must be at least 1");
        }
    }
}
