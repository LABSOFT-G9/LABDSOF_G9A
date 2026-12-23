package pt.isep.bmc.issue.domain.event;

import java.time.Instant;
import java.util.Objects;
import java.util.UUID;
import pt.isep.bmc.issue.domain.building.BuildingId;
import pt.isep.bmc.issue.domain.membership.MembershipId;
import pt.isep.bmc.issue.domain.membership.MembershipRole;
import pt.isep.bmc.issue.domain.membership.UserId;

/**
 * A user holds a role in a building (technical design 4.4). Feeds Dispatch's
 * administrator projection, which applies it by the membership's version.
 * Carries the validity, so Dispatch stops counting the membership when it
 * ends, without a second event (#154, row 8).
 *
 * @param validUntil end of validity (exclusive), or {@code null} when open-ended
 */
public record MembershipGranted(
        MembershipId membershipId,
        UserId userId,
        BuildingId buildingId,
        MembershipRole role,
        long membershipVersion,
        Instant validFrom,
        Instant validUntil,
        Instant occurredAt)
        implements DomainEvent {

    public MembershipGranted {
        Objects.requireNonNull(validFrom, "validFrom");
    }

    @Override
    public String type() {
        return "MembershipGranted";
    }

    @Override
    public UUID aggregateId() {
        return membershipId.value();
    }

    @Override
    public long aggregateVersion() {
        return membershipVersion;
    }
}
