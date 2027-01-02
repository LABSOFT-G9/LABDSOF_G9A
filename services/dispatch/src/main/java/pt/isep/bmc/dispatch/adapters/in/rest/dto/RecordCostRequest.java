package pt.isep.bmc.dispatch.adapters.in.rest.dto;

/**
 * Body of {@code PUT /interventions/{id}/cost}.
 *
 * @param amount a decimal string with two decimals such as {@code "85.00"}, so nothing is rounded
 * @param reason only counts, and is then required, when an administrator saves it
 */
public record RecordCostRequest(String amount, String currency, String source, String reason) {

    /** Never prints the amount, the source or the reason: Spring logs request bodies at DEBUG. */
    @Override
    public String toString() {
        return "RecordCostRequest[]";
    }
}
