package pt.isep.bmc.dispatch.domain;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static pt.isep.bmc.dispatch.domain.DomainFixtures.*;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import pt.isep.bmc.dispatch.domain.contractor.Availability;
import pt.isep.bmc.dispatch.domain.contractor.Contractor;
import pt.isep.bmc.dispatch.domain.contractor.ContractorEligibility;
import pt.isep.bmc.dispatch.domain.contractor.ContractorId;
import pt.isep.bmc.dispatch.domain.contractor.ContractorRanking;
import pt.isep.bmc.dispatch.domain.contractor.RankedContractor;
import pt.isep.bmc.dispatch.domain.contractor.RankingFacts;
import pt.isep.bmc.dispatch.domain.contractor.RankingPolicy;

/** US-12: the comparison cases C1–C9 of the story's record, against US-06's order. Synthetic values only. */
class ContractorRankingTest {

    private static final RankingPolicy POLICY = policy(50, 30, 20);

    private final List<Contractor> catalogue = new ArrayList<>();
    private final Map<ContractorId, RankingFacts> facts = new HashMap<>();

    @Test
    void c1ConflictingCriteriaTheNearerAndFreeContractorBeatsTheCheaperOne() {
        add(1, "Aqua", "40.00", "18.0", Availability.LIMITED);
        add(2, "Plumbing", "55.00", "4.0", Availability.AVAILABLE);

        assertThat(names(us06())).containsExactly("Aqua", "Plumbing");
        assertThat(lines(rank())).containsExactly(
                "Plumbing 77.7 = 31.7 + 26.0 + 20.0", "Aqua 58.7 = 36.7 + 12.0 + 10.0");
    }

    @Test
    void c2BestOnPriceOnlyDoesNotTieWithBestOnTheOtherTwo() {
        add(1, "Cheap", "50.00", "10.0", Availability.LIMITED);
        add(2, "Near", "60.00", "5.0", Availability.AVAILABLE);

        assertThat(lines(rank())).containsExactly(
                "Near 75.0 = 30.0 + 25.0 + 20.0", "Cheap 63.3 = 33.3 + 20.0 + 10.0");
    }

    @Test
    void c3EqualTotalsKeepNameThenId() {
        add(3, "Beta", "60.00", "6.0", Availability.AVAILABLE);
        add(2, "Alpha", "60.00", "6.0", Availability.AVAILABLE);
        add(1, "Alpha", "75.00", "1.0", Availability.AVAILABLE); // another way to 74.0

        ContractorRanking.Result result = rank();
        assertThat(result.items()).extracting(c -> c.score().orElseThrow().total())
                .containsOnly(new BigDecimal("74.0"));
        assertThat(result.items()).extracting(c -> c.eligible().contractor().id())
                .containsExactly(contractorId(1), contractorId(2), contractorId(3));
    }

    @Test
    void c4AnUnknownValueIsNotZeroItLeavesTheContractorUnrankedButListed() {
        add(1, "Aaa no price", null, "1.0", Availability.AVAILABLE);
        add(2, "Bbb no distance", "10.00", null, Availability.AVAILABLE);
        add(3, "Ccc no availability", "10.00", "1.0", null);
        add(4, "Ddd", "80.00", "20.0", Availability.LIMITED);
        add(5, "Eee", "70.00", "20.0", Availability.LIMITED);

        ContractorRanking.Result result = rank();
        assertThat(result.ranked()).isTrue();
        assertThat(names(result.items())).containsExactly(
                "Eee", "Ddd", "Aaa no price", "Bbb no distance", "Ccc no availability");
        assertThat(result.items().subList(2, 5)).allSatisfy(c -> assertThat(c.score()).isEmpty())
                .extracting(RankedContractor::unknown)
                .containsExactly(List.of("price"), List.of("distance"), List.of("availability"));
    }

    @Test
    void c5AStaleAvailabilityIsShownAsStaleAndNotScored() {
        add(1, "Aaa stale", "10.00", "1.0", Availability.AVAILABLE, NOW.minus(Duration.ofDays(7)).minusMillis(1));
        add(2, "Bbb just fresh", "90.00", "9.0", Availability.AVAILABLE, NOW.minus(Duration.ofDays(7)));
        add(3, "Ccc", "80.00", "9.0", Availability.AVAILABLE);
        add(4, "Ddd in the future", "10.00", "1.0", Availability.AVAILABLE, NOW.plusMillis(1));

        ContractorRanking.Result result = rank();
        assertThat(names(result.items())).containsExactly("Ccc", "Bbb just fresh", "Aaa stale", "Ddd in the future");
        assertThat(result.items()).extracting(RankedContractor::stale).containsExactly(
                List.of(), List.of(), List.of("availability"), List.of("availability"));
        assertThat(result.items()).allSatisfy(c -> assertThat(c.unknown()).isEmpty());
    }

    @Test
    void c6WithFewerThanTwoComparableContractorsUs06sOrderStandsAndNobodyIsScored() {
        add(1, "Zeta complete", "10.00", "1.0", Availability.AVAILABLE);
        add(2, "Alpha", null, "1.0", Availability.AVAILABLE);

        ContractorRanking.Result result = rank();
        assertThat(result.ranked()).isFalse();
        assertThat(names(result.items())).isEqualTo(names(us06())).containsExactly("Alpha", "Zeta complete");
        assertThat(result.items()).allSatisfy(c -> assertThat(c.score()).isEmpty());

        facts.clear();
        assertThat(rank().ranked()).as("nothing known at all").isFalse();
        catalogue.clear();
        assertThat(rank().items()).as("nobody eligible").isEmpty();
    }

    @Test
    void c7AHighScoreNeverMakesAnIneligibleContractorSelectable() {
        add(1, "Aqua", "140.00", "29.0", Availability.UNAVAILABLE);
        add(2, "Plumbing", "130.00", "29.0", Availability.UNAVAILABLE);
        catalogue.add(contractor(3, "Inactive", "plumbing", false, BUILDING_A));
        catalogue.add(contractor(4, "Electrical", "electrical", true, BUILDING_A));
        catalogue.add(contractor(5, "Other building", "plumbing", true, BUILDING_B));
        for (int n = 3; n <= 5; n++) {
            facts.put(contractorId(n), known("1.00", "0.0", Availability.AVAILABLE, NOW));
        }

        assertThat(names(rank().items())).containsExactly("Plumbing", "Aqua");
    }

    @Test
    void c8ValuesAtOrBeyondTheScalesEarnNothingNeverLess() {
        add(1, "At the end", "150.00", "30.0", Availability.UNAVAILABLE);
        add(2, "Beyond", "900.00", "400.0", Availability.UNAVAILABLE);
        add(3, "Next door", "0.01", "0.0", Availability.AVAILABLE);

        assertThat(lines(rank())).containsExactly("Next door 100.0 = 50.0 + 30.0 + 20.0",
                "At the end 0.0 = 0.0 + 0.0 + 0.0", "Beyond 0.0 = 0.0 + 0.0 + 0.0");
    }

    @Test
    void c9TheSameInputsGiveTheSameOrderAndAScoreDoesNotDependOnWhoElseIsListed() {
        add(1, "Aqua", "40.00", "18.0", Availability.LIMITED);
        add(2, "Plumbing", "55.00", "4.0", Availability.AVAILABLE);
        List<String> two = lines(rank());
        Collections.reverse(catalogue);
        assertThat(lines(rank())).isEqualTo(two);

        add(3, "Cheapest", "5.00", "29.0", Availability.UNAVAILABLE);
        assertThat(lines(rank())).containsAll(two);
    }

    @ParameterizedTest
    @CsvSource({"50,30,21", "50,30,19", "110,-10,0", "0,0,0"})
    void weightsThatAreNegativeOrDoNotAddUpTo100AreRefused(int price, int distance, int availability) {
        assertThatThrownBy(() -> policy(price, distance, availability)).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void scalesAndMaximumAgeMustBeAboveZero() {
        BigDecimal one = BigDecimal.ONE;
        Duration day = Duration.ofDays(1);
        assertThatThrownBy(() -> new RankingPolicy(50, 30, 20, BigDecimal.ZERO, one, day))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new RankingPolicy(50, 30, 20, one, one.negate(), day))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new RankingPolicy(50, 30, 20, one, one, Duration.ZERO))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void invalidFactsAreRefused() {
        assertThatThrownBy(() -> new RankingFacts.Price(BigDecimal.ZERO, NOW))
                .as("zero is not how unknown is written").isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new RankingFacts.Distance(new BigDecimal("-0.1"), NOW))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> Availability.of("maybe")).isInstanceOf(IllegalArgumentException.class);
    }

    private static RankingPolicy policy(int price, int distance, int availability) {
        return new RankingPolicy(price, distance, availability, new BigDecimal("150"), new BigDecimal("30"),
                Duration.ofDays(7));
    }

    private void add(int n, String name, String price, String km, Availability level) {
        add(n, name, price, km, level, NOW.minusSeconds(3600));
    }

    private void add(int n, String name, String price, String km, Availability level, Instant availabilityAt) {
        catalogue.add(contractor(n, name, "plumbing", true, BUILDING_A));
        facts.put(contractorId(n), known(price, km, level, availabilityAt));
    }

    private static RankingFacts known(String price, String km, Availability level, Instant availabilityAt) {
        return new RankingFacts(
                Optional.ofNullable(price).map(p -> new RankingFacts.Price(new BigDecimal(p), NOW)),
                Optional.ofNullable(km).map(d -> new RankingFacts.Distance(new BigDecimal(d), NOW)),
                Optional.ofNullable(level).map(l -> new RankingFacts.AvailabilityIndication(l, availabilityAt)));
    }

    private ContractorRanking.Result rank() {
        return ContractorRanking.rank(
                ContractorEligibility.rank(catalogue, dispatchablePlumbing()), facts, POLICY, NOW);
    }

    /** US-06's order, for comparison. */
    private List<RankedContractor> us06() {
        return ContractorRanking.rank(
                ContractorEligibility.rank(catalogue, dispatchablePlumbing()), Map.of(), POLICY, NOW).items();
    }

    private static List<String> names(List<RankedContractor> items) {
        return items.stream().map(c -> c.eligible().contractor().displayName()).toList();
    }

    private static List<String> lines(ContractorRanking.Result result) {
        assertThat(result.ranked()).isTrue();
        return result.items().stream()
                .map(c -> c.eligible().contractor().displayName() + c.score()
                        .map(s -> " " + s.total() + " = " + s.price() + " + " + s.distance() + " + " + s.availability())
                        .orElse(" unranked"))
                .toList();
    }
}
