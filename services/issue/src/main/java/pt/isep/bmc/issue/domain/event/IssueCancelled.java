package pt.isep.bmc.issue.domain.event;

import java.time.Instant;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import pt.isep.bmc.issue.domain.building.BuildingId;
import pt.isep.bmc.issue.domain.issue.IssueId;

/**
 * An administrator cancelled the issue (technical design 3.1 and 4.4;
 * {@code bmc.issue.v1.IssueCancelled}). Dispatch cancels the active
 * intervention. Never carries the reason.
 *
 * @param activeInterventionId the intervention that had not ended, if any
 */
public record IssueCancelled(
        IssueId issueId,
        BuildingId buildingId,
        long issueVersion,
        Optional<UUID> activeInterventionId,
        Instant occurredAt)
        implements DomainEvent {

    public IssueCancelled {
        Objects.requireNonNull(activeInterventionId, "activeInterventionId");
    }

    @Override
    public String type() {
        return "IssueCancelled";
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
