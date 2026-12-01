package pt.isep.bmc.issue.application.port.out;

import java.util.List;
import pt.isep.bmc.issue.domain.building.BuildingId;
import pt.isep.bmc.issue.domain.membership.Membership;
import pt.isep.bmc.issue.domain.membership.UserId;

public interface MembershipRepository {

    /** Every membership of the user, active or not; the domain decides what counts. */
    List<Membership> findByUser(UserId userId);

    /** Every membership in the building, active or not, for choosing notification recipients (US-10-03). */
    List<Membership> findByBuilding(BuildingId buildingId);

    /** Every membership, active or revoked (rows are never deleted). */
    List<Membership> findAll();
}
