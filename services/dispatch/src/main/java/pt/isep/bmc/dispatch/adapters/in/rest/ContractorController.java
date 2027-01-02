package pt.isep.bmc.dispatch.adapters.in.rest;

import java.util.List;
import org.springframework.http.MediaType;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import pt.isep.bmc.dispatch.adapters.in.rest.dto.EligibleContractorsResponse;
import pt.isep.bmc.dispatch.application.port.in.ListEligibleContractorsQuery;
import pt.isep.bmc.dispatch.application.query.EligibleContractors;
import pt.isep.bmc.dispatch.domain.contractor.Contractor;
import pt.isep.bmc.dispatch.domain.contractor.ContractorEligibility;
import pt.isep.bmc.dispatch.domain.contractor.ContractorRanking;
import pt.isep.bmc.dispatch.domain.contractor.RankedContractor;
import pt.isep.bmc.dispatch.domain.contractor.RankingFacts;
import pt.isep.bmc.dispatch.domain.contractor.RankingPolicy;
import pt.isep.bmc.dispatch.domain.shared.IssueId;
import pt.isep.bmc.dispatch.domain.shared.ValidationException;

/**
 * The contractors an administrator may select for an issue (US-06, ranked by
 * US-12, technical design 4.2). Paths are service-relative; the edge serves them under
 * {@code /api/dispatch}.
 */
@RestController
@RequestMapping(path = "/contractors", produces = MediaType.APPLICATION_JSON_VALUE)
class ContractorController {

    private final ListEligibleContractorsQuery eligible;

    ContractorController(ListEligibleContractorsQuery eligible) {
        this.eligible = eligible;
    }

    /**
     * Eligible contractors for the issue, in the documented order, with the
     * criteria used. {@code 404} when the issue is unknown or the caller does
     * not administer its building.
     */
    @GetMapping
    EligibleContractorsResponse list(
            @AuthenticationPrincipal Jwt jwt, @RequestParam(name = "issueId", required = false) String issueId) {
        RequestIds.check(issueId, "issueId").ifPresent(violation -> {
            throw new ValidationException(List.of(violation));
        });
        EligibleContractors result = eligible.list(Actors.of(jwt), new IssueId(RequestIds.parse(issueId).orElseThrow()));
        boolean ranked = result.ranking().ranked();
        RankingPolicy policy = result.policy();
        return new EligibleContractorsResponse(
                result.issueId().toString(),
                new EligibleContractorsResponse.Criteria(
                        result.category().orElse(null),
                        result.issueState(),
                        result.dispatchable(),
                        List.of("active", "specialisation", "coverage:building"),
                        ranked ? ContractorRanking.ORDER : ContractorEligibility.ORDER,
                        new EligibleContractorsResponse.Ranking(
                                ranked,
                                ranked ? null : "fewer_than_two_comparable",
                                new EligibleContractorsResponse.Weights(
                                        policy.priceWeight(), policy.distanceWeight(), policy.availabilityWeight()),
                                policy.priceScaleEur().toPlainString(),
                                policy.distanceScaleKm().toPlainString(),
                                policy.availabilityMaxAge().toDays())),
                result.ranking().items().stream().map(ContractorController::item).toList());
    }

    private static EligibleContractorsResponse.Item item(RankedContractor ranked) {
        Contractor contractor = ranked.eligible().contractor();
        RankingFacts facts = ranked.facts();
        return new EligibleContractorsResponse.Item(
                contractor.id().toString(),
                contractor.displayName(),
                contractor.synthetic(),
                contractor.specialisations().stream().sorted().toList(),
                ranked.eligible().matched(),
                ranked.unknown(),
                ranked.stale(),
                facts.price()
                        .map(p -> new EligibleContractorsResponse.Price(
                                p.eurPerVisit().toPlainString(), "EUR", p.updatedAt().toString()))
                        .orElse(null),
                facts.distance()
                        .map(d -> new EligibleContractorsResponse.Distance(
                                d.km().toPlainString(), d.updatedAt().toString()))
                        .orElse(null),
                facts.availability()
                        .map(a -> new EligibleContractorsResponse.Availability(
                                a.level().code(), a.updatedAt().toString()))
                        .orElse(null),
                ranked.score()
                        .map(s -> new EligibleContractorsResponse.Score(
                                s.total().toPlainString(),
                                s.price().toPlainString(),
                                s.distance().toPlainString(),
                                s.availability().toPlainString()))
                        .orElse(null));
    }
}
