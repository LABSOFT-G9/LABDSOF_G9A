package pt.isep.bmc.dispatch.application.query;

import java.util.Objects;
import java.util.Optional;
import pt.isep.bmc.dispatch.domain.contractor.ContractorRanking;
import pt.isep.bmc.dispatch.domain.contractor.RankingPolicy;
import pt.isep.bmc.dispatch.domain.shared.IssueId;

/**
 * The answer to "which contractors may I select for this issue?" (US-06):
 * the eligible contractors, ranked when they can be compared (US-12), and the
 * criteria used, so the order and an empty list can be explained.
 *
 * @param issueState   the issue's state in Dispatch's projection
 * @param dispatchable whether an intervention may be created for the issue now
 * @param category     the issue's decided category; empty while undecided, and then nobody is eligible
 * @param ranking      the contractors in order, and whether the score decided it
 * @param policy       the weights, scales and freshness limit used
 */
public record EligibleContractors(
        IssueId issueId,
        String issueState,
        boolean dispatchable,
        Optional<String> category,
        ContractorRanking.Result ranking,
        RankingPolicy policy) {

    public EligibleContractors {
        Objects.requireNonNull(issueId, "issueId");
        Objects.requireNonNull(category, "category");
        Objects.requireNonNull(ranking, "ranking");
        Objects.requireNonNull(policy, "policy");
    }
}
