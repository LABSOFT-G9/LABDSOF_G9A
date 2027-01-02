package pt.isep.bmc.issue.application.query;

import java.time.Clock;
import java.time.Instant;
import pt.isep.bmc.issue.application.error.NotFoundException;
import pt.isep.bmc.issue.application.port.in.GetBuildingKpisQuery;
import pt.isep.bmc.issue.application.port.out.BuildingKpiReadModel;
import pt.isep.bmc.issue.application.port.out.BuildingRepository;
import pt.isep.bmc.issue.application.port.out.MembershipRepository;
import pt.isep.bmc.issue.application.port.out.TransactionRunner;
import pt.isep.bmc.issue.domain.building.BuildingId;
import pt.isep.bmc.issue.domain.membership.BuildingAccess;
import pt.isep.bmc.issue.domain.membership.UserId;

/**
 * A building's figures (US-25, #218) for its administrators. Everyone else,
 * residents of the building included, gets not found: the figures count
 * issues a resident may not see.
 */
public final class BuildingKpisQueryService implements GetBuildingKpisQuery {

    private final TransactionRunner transactions;
    private final MembershipRepository memberships;
    private final BuildingRepository buildings;
    private final BuildingKpiReadModel readModel;
    private final Clock clock;

    public BuildingKpisQueryService(
            TransactionRunner transactions,
            MembershipRepository memberships,
            BuildingRepository buildings,
            BuildingKpiReadModel readModel,
            Clock clock) {
        this.transactions = transactions;
        this.memberships = memberships;
        this.buildings = buildings;
        this.readModel = readModel;
        this.clock = clock;
    }

    @Override
    public BuildingKpis get(UserId actor, BuildingId building) {
        return transactions.readOnly(() -> {
            Instant now = clock.instant();
            if (!BuildingAccess.of(actor, memberships.findByUser(actor), now).administers(building)) {
                throw new NotFoundException();
            }
            return BuildingKpis.of(building, buildings.findAreas(building), readModel.findFacts(building), now);
        });
    }
}
