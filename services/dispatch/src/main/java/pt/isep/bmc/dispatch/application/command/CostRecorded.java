package pt.isep.bmc.dispatch.application.command;

import pt.isep.bmc.dispatch.domain.intervention.CostAction;
import pt.isep.bmc.dispatch.domain.intervention.InterventionId;

/**
 * @param version  the intervention's version after the save
 * @param number   the cost record's number
 * @param replayed true when an earlier result was returned for a repeated idempotency key
 */
public record CostRecorded(
        InterventionId interventionId, long version, int number, CostAction action, boolean replayed) {
}
