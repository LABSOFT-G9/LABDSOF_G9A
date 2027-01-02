package pt.isep.bmc.issue.application.port.out;

import java.util.List;
import pt.isep.bmc.issue.application.query.IssueFacts;
import pt.isep.bmc.issue.domain.building.BuildingId;

/** Query side for a building's figures (US-25, #218): one slim row per issue, no texts. */
@FunctionalInterface
public interface BuildingKpiReadModel {

    /** Every issue of the building, whatever its state or age. */
    List<IssueFacts> findFacts(BuildingId building);
}
