package pt.isep.bmc.dispatch.domain.contractor;

import java.util.List;
import java.util.Objects;
import java.util.Optional;

/**
 * An eligible contractor with what is known about it and, when it was ranked, its score (US-12).
 *
 * @param unknown criteria the catalogue does not know
 * @param stale   criteria it knows, but too old to compare
 * @param score   empty when the contractor was not ranked; it may still be selected
 */
public record RankedContractor(
        EligibleContractor eligible,
        RankingFacts facts,
        List<String> unknown,
        List<String> stale,
        Optional<ContractorScore> score) {

    public RankedContractor {
        Objects.requireNonNull(eligible, "eligible");
        Objects.requireNonNull(facts, "facts");
        Objects.requireNonNull(score, "score");
        unknown = List.copyOf(unknown);
        stale = List.copyOf(stale);
    }

    /** Whether every criterion is known and current. */
    boolean comparable() {
        return unknown.isEmpty() && stale.isEmpty();
    }
}
