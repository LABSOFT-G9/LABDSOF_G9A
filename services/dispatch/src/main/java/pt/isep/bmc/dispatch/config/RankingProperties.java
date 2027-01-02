package pt.isep.bmc.dispatch.config;

import java.math.BigDecimal;
import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;
import pt.isep.bmc.dispatch.domain.contractor.RankingPolicy;

/** The contractor ranking's weights, scales and freshness limit (US-12), from {@code application.yml}. */
@ConfigurationProperties("bmc.ranking")
record RankingProperties(
        int priceWeight,
        int distanceWeight,
        int availabilityWeight,
        BigDecimal priceScaleEur,
        BigDecimal distanceScaleKm,
        Duration availabilityMaxAge) {

    /** Refuses invalid values, so the service does not start with them. */
    RankingPolicy policy() {
        return new RankingPolicy(
                priceWeight, distanceWeight, availabilityWeight, priceScaleEur, distanceScaleKm, availabilityMaxAge);
    }
}
