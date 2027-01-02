package pt.isep.bmc.dispatch.domain.contractor;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.Objects;
import java.util.Optional;

/**
 * What the catalogue knows about a contractor for one building beyond
 * eligibility (US-12), each with when it was updated. An empty value is
 * unknown: never a price of zero, a short distance or a free contractor.
 * Invalid values are refused here and by the database's checks.
 */
public record RankingFacts(
        Optional<Price> price, Optional<Distance> distance, Optional<AvailabilityIndication> availability) {

    public static final RankingFacts NONE = new RankingFacts(Optional.empty(), Optional.empty(), Optional.empty());

    public RankingFacts {
        Objects.requireNonNull(price, "price");
        Objects.requireNonNull(distance, "distance");
        Objects.requireNonNull(availability, "availability");
    }

    /** EUR per visit, above zero. */
    public record Price(BigDecimal eurPerVisit, Instant updatedAt) {
        public Price {
            Objects.requireNonNull(updatedAt, "updatedAt");
            if (eurPerVisit.signum() <= 0) {
                throw new IllegalArgumentException("a price per visit must be above zero");
            }
        }
    }

    /** Kilometres from the contractor's base to the building; the base itself is never stored or shown. */
    public record Distance(BigDecimal km, Instant updatedAt) {
        public Distance {
            Objects.requireNonNull(updatedAt, "updatedAt");
            if (km.signum() < 0) {
                throw new IllegalArgumentException("a distance must not be negative");
            }
        }
    }

    public record AvailabilityIndication(Availability level, Instant updatedAt) {
        public AvailabilityIndication {
            Objects.requireNonNull(level, "level");
            Objects.requireNonNull(updatedAt, "updatedAt");
        }
    }
}
