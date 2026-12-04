package pt.isep.bmc.issue.domain.event;

import java.time.Instant;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import pt.isep.bmc.issue.domain.building.BuildingId;
import pt.isep.bmc.issue.domain.issue.IssueId;
import pt.isep.bmc.issue.domain.issue.ResolutionKind;

/**
 * An administrator closed the issue as resolved (technical design 3.1 and
 * 4.4; {@code bmc.issue.v1.IssueResolved}). Dispatch closes or cancels the
 * active intervention. Never carries the reason.
 *
 * @param activeInterventionId the intervention that had not ended, if any
 */
public record IssueResolved(
        IssueId issueId,
        BuildingId buildingId,
        long issueVersion,
        ResolutionKind resolutionKind,
        Optional<UUID> activeInterventionId,
        Instant occurredAt)
        implements DomainEvent {

    public IssueResolved {
        Objects.requireNonNull(resolutionKind, "resolutionKind");
        Objects.requireNonNull(activeInterventionId, "activeInterventionId");
    }

    @Override
    public String type() {
        return "IssueResolved";
    }

    @Override
    public UUID aggregateId() {
        return issueId.value();
    }

    @Override
    public long aggregateVersion() {
        return issueVersion;
    }
}
