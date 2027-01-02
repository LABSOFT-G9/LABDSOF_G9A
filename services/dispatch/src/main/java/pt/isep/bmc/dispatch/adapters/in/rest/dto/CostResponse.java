package pt.isep.bmc.dispatch.adapters.in.rest.dto;

/**
 * One saved value of the cost (US-11).
 *
 * @param amount a decimal string with two decimals
 * @param action {@code proposed} by the contractor; {@code confirmed} or {@code corrected} by an administrator
 * @param reason the administrator's reason; null for a proposal, and never shown to the contractor
 */
public record CostResponse(
        int number,
        String amount,
        String currency,
        String source,
        String action,
        String reason,
        String recordedAt) {
}
