package pt.isep.bmc.dispatch.domain.contractor;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * Orders the contractors US-06 already found eligible by price, distance and
 * indicative availability (US-12). It never adds or removes one.
 *
 * <ul>
 *   <li><b>Points:</b> price and distance earn {@code weight × (1 − value / scale)},
 *       and nothing from the scale's end on; availability earns all, half or
 *       none of its weight. The scales are fixed, so a contractor's score does
 *       not depend on who else is listed.</li>
 *   <li><b>Order:</b> highest total first; a tie keeps US-06's order (name, then ID).</li>
 *   <li><b>Unknown or stale data:</b> no score. Those contractors follow the
 *       ranked ones, in US-06's order, and may still be selected.</li>
 *   <li><b>Fallback:</b> with fewer than two comparable contractors nobody is
 *       scored and US-06's order stands.</li>
 * </ul>
 */
public final class ContractorRanking {

    public static final String PRICE = "price";
    public static final String DISTANCE = "distance";
    public static final String AVAILABILITY = "availability";

    /** The order when contractors were ranked: the score, then US-06's order. */
    public static final List<String> ORDER = List.of("score", "displayName", "contractorId");

    private static final int MINIMUM_COMPARABLE = 2;
    private static final BigDecimal HUNDRED = BigDecimal.valueOf(100);

    /** @param ranked whether the score decided the order; if not, it is US-06's */
    public record Result(boolean ranked, List<RankedContractor> items) {
        public Result {
            items = List.copyOf(items);
        }
    }

    private ContractorRanking() {
    }

    /**
     * @param eligible the eligible contractors, in US-06's order
     * @param facts    what the catalogue knows for the issue's building; a missing entry means nothing is known
     */
    public static Result rank(
            List<EligibleContractor> eligible,
            Map<ContractorId, RankingFacts> facts,
            RankingPolicy policy,
            Instant now) {
        List<RankedContractor> unscored = eligible.stream()
                .map(e -> describe(e, facts.getOrDefault(e.contractor().id(), RankingFacts.NONE), policy, now))
                .toList();
        if (unscored.stream().filter(RankedContractor::comparable).count() < MINIMUM_COMPARABLE) {
            return new Result(false, unscored);
        }
        // List.sort is stable, so a tie keeps US-06's order.
        List<RankedContractor> items = new ArrayList<>(unscored.stream()
                .filter(RankedContractor::comparable)
                .map(c -> new RankedContractor(
                        c.eligible(), c.facts(), c.unknown(), c.stale(), Optional.of(score(c.facts(), policy))))
                .toList());
        items.sort(Comparator.comparing(
                (RankedContractor c) -> c.score().orElseThrow().total(), Comparator.reverseOrder()));
        unscored.stream().filter(c -> !c.comparable()).forEach(items::add);
        return new Result(true, items);
    }

    private static RankedContractor describe(
            EligibleContractor eligible, RankingFacts facts, RankingPolicy policy, Instant now) {
        List<String> unknown = new ArrayList<>();
        if (facts.price().isEmpty()) {
            unknown.add(PRICE);
        }
        if (facts.distance().isEmpty()) {
            unknown.add(DISTANCE);
        }
        if (facts.availability().isEmpty()) {
            unknown.add(AVAILABILITY);
        }
        // Only availability changes within days. A time in the future is not a current indication either.
        boolean stale = facts.availability()
                .map(RankingFacts.AvailabilityIndication::updatedAt)
                .filter(at -> at.isAfter(now) || at.isBefore(now.minus(policy.availabilityMaxAge())))
                .isPresent();
        return new RankedContractor(
                eligible, facts, unknown, stale ? List.of(AVAILABILITY) : List.of(), Optional.empty());
    }

    private static ContractorScore score(RankingFacts facts, RankingPolicy policy) {
        return new ContractorScore(
                descending(policy.priceWeight(), facts.price().orElseThrow().eurPerVisit(), policy.priceScaleEur()),
                descending(policy.distanceWeight(), facts.distance().orElseThrow().km(), policy.distanceScaleKm()),
                BigDecimal.valueOf((long) policy.availabilityWeight()
                                * facts.availability().orElseThrow().level().percent())
                        .divide(HUNDRED, 1, RoundingMode.HALF_UP));
    }

    /** {@code weight × (1 − value / scale)}, not below zero, to one decimal. */
    private static BigDecimal descending(int weight, BigDecimal value, BigDecimal scale) {
        BigDecimal left = scale.subtract(value).max(BigDecimal.ZERO);
        return left.multiply(BigDecimal.valueOf(weight)).divide(scale, 1, RoundingMode.HALF_UP);
    }
}
