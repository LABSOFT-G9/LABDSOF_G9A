package pt.isep.bmc.issue.application.query;

import java.time.Instant;
import java.util.Objects;
import pt.isep.bmc.issue.domain.issue.AssociationStatus;
import pt.isep.bmc.issue.domain.issue.IssueId;
import pt.isep.bmc.issue.domain.issue.IssueState;
import pt.isep.bmc.issue.domain.issue.TriageReason;

/**
 * An issue an administrator linked to another one, or rejected as its
 * duplicate (US-05), as that other issue shows it. For administrators only.
 *
 * @param version the issue's version now, which undoing needs
 */
public record AssociationView(
        IssueId issueId,
        long version,
        IssueState state,
        String areaLabel,
        Instant createdAt,
        AssociationStatus status,
        Instant decidedAt,
        TriageReason reason) {

    public AssociationView {
        Objects.requireNonNull(issueId, "issueId");
        Objects.requireNonNull(state, "state");
        Objects.requireNonNull(areaLabel, "areaLabel");
        Objects.requireNonNull(createdAt, "createdAt");
        Objects.requireNonNull(status, "status");
        Objects.requireNonNull(decidedAt, "decidedAt");
        Objects.requireNonNull(reason, "reason");
    }
}
