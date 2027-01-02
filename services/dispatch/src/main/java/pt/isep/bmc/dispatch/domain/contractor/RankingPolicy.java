package pt.isep.bmc.dispatch.domain.contractor;

import java.math.BigDecimal;
import java.time.Duration;
import java.util.Objects;

/**
 * The weights, scales and freshness limit of the ranking (US-12). An invalid
 * policy is refused, so the service does not start with one.
 *
 * @param priceWeight        points for the best price; the three weights add up to 100
 * @param distanceWeight     points for no distance
 * @param availabilityWeight points for {@link Availability#AVAILABLE}
 * @param priceScaleEur      the price per visit from which the price earns nothing
 * @param distanceScaleKm    the distance from which the distance earns nothing
 * @param availabilityMaxAge an older availability indication is stale
 */
public record RankingPolicy(
        int priceWeight,
        int distanceWeight,
        int availabilityWeight,
        BigDecimal priceScaleEur,
        BigDecimal distanceScaleKm,
        Duration availabilityMaxAge) {

    public RankingPolicy {
        Objects.requireNonNull(priceScaleEur, "priceScaleEur");
        Objects.requireNonNull(distanceScaleKm, "distanceScaleKm");
        Objects.requireNonNull(availabilityMaxAge, "availabilityMaxAge");
        if (priceWeight < 0 || distanceWeight < 0 || availabilityWeight < 0
                || priceWeight + distanceWeight + availabilityWeight != 100) {
            throw new IllegalArgumentException("ranking weights must not be negative and must add up to 100");
        }
        if (priceScaleEur.signum() <= 0 || distanceScaleKm.signum() <= 0) {
            throw new IllegalArgumentException("ranking scales must be above zero");
        }
        if (!availabilityMaxAge.isPositive()) {
            throw new IllegalArgumentException("the availability's maximum age must be above zero");
        }
    }
}
