package pt.isep.bmc.issue.domain.event;

import java.time.Instant;
import java.util.Objects;
import java.util.UUID;
import pt.isep.bmc.issue.domain.building.BuildingId;
import pt.isep.bmc.issue.domain.issue.IssueId;
import pt.isep.bmc.issue.domain.issue.ReopenReason;

/**
 * An administrator reopened a resolved issue: it is back in triage, and its
 * earlier interventions stay ended (technical design 3.1 and 4.4;
 * {@code bmc.issue.v1.IssueReopened}). Carries the reason code, never the text.
 */
public record IssueReopened(
        IssueId issueId,
        BuildingId buildingId,
        long issueVersion,
        ReopenReason reasonCode,
        Instant occurredAt)
        implements DomainEvent {

    public IssueReopened {
        Objects.requireNonNull(reasonCode, "reasonCode");
    }

    @Override
    public String type() {
        return "IssueReopened";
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
