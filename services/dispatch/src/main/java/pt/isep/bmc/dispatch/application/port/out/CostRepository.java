package pt.isep.bmc.dispatch.application.port.out;

import java.util.Optional;
import pt.isep.bmc.dispatch.domain.intervention.CostRecord;
import pt.isep.bmc.dispatch.domain.intervention.InterventionId;

/** Cost records (US-11), every one kept and none changed. Written under the intervention's lock. */
public interface CostRepository {

    void add(CostRecord cost);

    /** The current cost: the last record. Empty while the cost is unknown. */
    Optional<CostRecord> findLatestCost(InterventionId interventionId);

    /** The record a save created, found by the intervention's version after it. */
    Optional<CostRecord> findCostAt(InterventionId interventionId, long interventionVersion);
}
