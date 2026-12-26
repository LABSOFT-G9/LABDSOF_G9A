package pt.isep.bmc.issue.application.port.in;

import pt.isep.bmc.issue.application.query.BuildingKpis;
import pt.isep.bmc.issue.domain.building.BuildingId;
import pt.isep.bmc.issue.domain.membership.UserId;

/** {@code GET /buildings/{id}/kpis} (US-25, #218). */
public interface GetBuildingKpisQuery {

    /**
     * The building's figures, for its active administrators only.
     *
     * @throws pt.isep.bmc.issue.application.error.NotFoundException for anyone else, residents of the building
     *         included: the figures count issues they may not see
     */
    BuildingKpis get(UserId actor, BuildingId building);
}
