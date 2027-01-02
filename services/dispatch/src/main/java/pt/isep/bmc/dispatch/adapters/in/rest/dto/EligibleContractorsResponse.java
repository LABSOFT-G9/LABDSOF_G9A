package pt.isep.bmc.dispatch.adapters.in.rest.dto;

import java.util.List;

/**
 * {@code 200} of {@code GET /contractors?issueId=} (technical design annex A
 * 1.3), with the criteria used so the client can explain the order and an
 * empty list (US-06, US-12). Amounts, kilometres and points are strings.
 */
public record EligibleContractorsResponse(String issueId, Criteria criteria, List<Item> items) {

    /**
     * @param category     the issue's decided category, or {@code null} while undecided (then nobody is eligible)
     * @param issueState   the issue's state as Dispatch last saw it
     * @param dispatchable whether a draft can be saved for the issue now
     * @param eligibility  what every listed contractor meets
     * @param order        the fields of the order, first one first
     * @param ranking      how the score is made, and whether it was used
     */
    public record Criteria(
            String category,
            String issueState,
            boolean dispatchable,
            List<String> eligibility,
            List<String> order,
            Ranking ranking) {
    }

    /**
     * @param applied             whether the score decided the order
     * @param fallbackReason      why not: {@code fewer_than_two_comparable}; {@code null} when applied
     * @param weights             the most points each criterion can earn
     * @param priceScaleEur       the price per visit from which the price earns nothing
     * @param distanceScaleKm     the distance from which the distance earns nothing
     * @param availabilityMaxDays an older availability indication is stale
     */
    public record Ranking(
            boolean applied,
            String fallbackReason,
            Weights weights,
            String priceScaleEur,
            String distanceScaleKm,
            long availabilityMaxDays) {
    }

    public record Weights(int price, int distance, int availability) {
    }

    /**
     * @param matched      what this contractor meets
     * @param unknown      what the catalogue does not know, never invented
     * @param stale        what it knows, but too old to compare
     * @param price        {@code null} when unknown, as are the two below
     * @param availability an indication, never an acceptance or a booking
     * @param score        {@code null} when the contractor was not ranked; it may still be selected
     */
    public record Item(
            String contractorId,
            String displayName,
            boolean synthetic,
            List<String> specialisations,
            List<String> matched,
            List<String> unknown,
            List<String> stale,
            Price price,
            Distance distance,
            Availability availability,
            Score score) {
    }

    /** Per visit. */
    public record Price(String amount, String currency, String updatedAt) {
    }

    public record Distance(String km, String updatedAt) {
    }

    /** @param level {@code available}, {@code limited} or {@code unavailable} */
    public record Availability(String level, String updatedAt) {
    }

    /** Points per criterion; they add up to {@code total}, out of 100. */
    public record Score(String total, String price, String distance, String availability) {
    }
}
