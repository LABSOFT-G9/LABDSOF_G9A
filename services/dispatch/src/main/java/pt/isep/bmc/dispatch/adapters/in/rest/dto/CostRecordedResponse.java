package pt.isep.bmc.dispatch.adapters.in.rest.dto;

/**
 * Answer of {@code PUT /interventions/{id}/cost}.
 *
 * @param version the intervention's version after the save
 * @param number  the cost record's number in the history
 * @param action  {@code proposed}, {@code confirmed} or {@code corrected}
 */
public record CostRecordedResponse(String interventionId, long version, int number, String action) {
}
