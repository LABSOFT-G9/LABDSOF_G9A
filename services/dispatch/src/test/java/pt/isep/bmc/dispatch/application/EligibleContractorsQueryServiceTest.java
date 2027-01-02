package pt.isep.bmc.dispatch.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static pt.isep.bmc.dispatch.application.ApplicationFixtures.*;

import java.math.BigDecimal;
import java.time.Duration;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import pt.isep.bmc.dispatch.application.InMemoryPorts.MutableClock;
import pt.isep.bmc.dispatch.application.query.EligibleContractors;
import pt.isep.bmc.dispatch.application.query.EligibleContractorsQueryService;
import pt.isep.bmc.dispatch.domain.contractor.Availability;
import pt.isep.bmc.dispatch.domain.contractor.Contractor;
import pt.isep.bmc.dispatch.domain.contractor.RankingFacts;
import pt.isep.bmc.dispatch.domain.contractor.RankingPolicy;
import pt.isep.bmc.dispatch.domain.shared.AccessDeniedException;
import pt.isep.bmc.dispatch.domain.shared.IssueId;
import pt.isep.bmc.dispatch.domain.shared.UserId;

/** US-12: who may read the ranking, what it is made from, and that reading it changes nothing. */
class EligibleContractorsQueryServiceTest {

    InMemoryPorts ports;
    MutableClock clock;
    EligibleContractorsQueryService service;
    IssueId issueId;

    @BeforeEach
    void setUp() {
        ports = ports();
        clock = new MutableClock(NOW);
        service = new EligibleContractorsQueryService(ports, ports, ports, ports,
                new RankingPolicy(50, 30, 20, new BigDecimal("150"), new BigDecimal("30"), Duration.ofDays(7)), clock);
        issueId = newIssueId();
        ports.issues.put(issueId, triagedPlumbing(issueId));
        know(PLUMBER, "55.00", "4.0", Availability.AVAILABLE);
        know(OTHER_PLUMBER, "40.00", "18.0", Availability.LIMITED);
        know(ELECTRICIAN, "1.00", "0.0", Availability.AVAILABLE);
    }

    void know(Contractor contractor, String price, String km, Availability level) {
        ports.rankingFacts.put(contractor.id(), new RankingFacts(
                Optional.of(new RankingFacts.Price(new BigDecimal(price), NOW)),
                Optional.of(new RankingFacts.Distance(new BigDecimal(km), NOW)),
                Optional.of(new RankingFacts.AvailabilityIndication(level, NOW))));
    }

    static List<Contractor> contractors(EligibleContractors answer) {
        return answer.ranking().items().stream().map(c -> c.eligible().contractor()).toList();
    }

    @Test
    void ranksOnlyTheEligibleOnesAndWritesNothing() {
        EligibleContractors answer = service.list(ADMIN_A, issueId);

        assertThat(answer.ranking().ranked()).isTrue();
        assertThat(contractors(answer)).as("not the electrician, whatever it would score")
                .containsExactly(PLUMBER, OTHER_PLUMBER);
        assertThat(service.list(ADMIN_A, issueId)).as("the same answer again").isEqualTo(answer);
        assertThat(ports.interventions).isEmpty();
        assertThat(ports.bookings).isEmpty();
        assertThat(ports.outbox).isEmpty();
        assertThat(ports.notifications).isEmpty();
        assertThat(ports.keys).isEmpty();
    }

    @Test
    void fallsBackToNameOrderOnceTheAvailabilityIsStaleByTheServicesClock() {
        clock.advance(Duration.ofDays(7).plusMillis(1));

        EligibleContractors answer = service.list(ADMIN_A, issueId);

        assertThat(answer.ranking().ranked()).isFalse();
        assertThat(contractors(answer)).containsExactly(OTHER_PLUMBER, PLUMBER);
    }

    @Test
    void onlyAnAdministratorOfTheBuildingMayReadIt() {
        for (UserId actor : List.of(ADMIN_B, RESIDENT_A1, CONTRACTOR_LOGIN)) {
            assertThatThrownBy(() -> service.list(actor, issueId)).isInstanceOf(AccessDeniedException.class);
        }
        assertThatThrownBy(() -> service.list(ADMIN_A, newIssueId())).isInstanceOf(AccessDeniedException.class);
    }
}
