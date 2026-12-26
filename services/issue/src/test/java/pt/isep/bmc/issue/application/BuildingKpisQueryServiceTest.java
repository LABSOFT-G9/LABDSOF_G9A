package pt.isep.bmc.issue.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static pt.isep.bmc.issue.application.SharingFixtures.*;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import pt.isep.bmc.issue.application.error.NotFoundException;
import pt.isep.bmc.issue.application.query.BuildingKpis;
import pt.isep.bmc.issue.application.query.BuildingKpisQueryService;
import pt.isep.bmc.issue.application.query.IssueFacts;
import pt.isep.bmc.issue.domain.building.Area;
import pt.isep.bmc.issue.domain.building.AreaId;
import pt.isep.bmc.issue.domain.building.AreaKind;
import pt.isep.bmc.issue.domain.issue.IssueCategory;
import pt.isep.bmc.issue.domain.issue.IssueId;
import pt.isep.bmc.issue.domain.issue.IssueState;
import pt.isep.bmc.issue.domain.issue.IssueUrgency;

/** US-25 (#218): a building's figures, for its administrators only. */
class BuildingKpisQueryServiceTest {

    static final Area UNIT = new Area(new AreaId(UUID.randomUUID()), A, "Unit 2B", AreaKind.UNIT);

    SharingFixtures world;
    InMemoryPorts ports;
    List<IssueFacts> facts;
    BuildingKpisQueryService service;

    @BeforeEach
    void setUp() {
        world = new SharingFixtures();
        ports = world.ports;
        ports.areas.put(UNIT.id(), UNIT);
        facts = new ArrayList<>();
        service = new BuildingKpisQueryService(ports, ports, ports,
                building -> facts.stream().filter(f -> ports.areas.get(f.areaId()).belongsTo(building)).toList(),
                CLOCK);
    }

    @Test
    void anAdministratorGetsTheFiguresOfTheBuilding() {
        // Undecided for 10 minutes: overdue. Undecided for a minute: not yet.
        IssueFacts overdue = issue(GARAGE, IssueState.RECEIVED, null, null, ago(600), null, false);
        IssueFacts fresh = issue(UNIT, IssueState.IN_TRIAGE, null, null, ago(60), null, false);
        // Decided an hour after the report, critical: urgent and under way.
        IssueFacts critical = issue(UNIT, IssueState.SCHEDULED, IssueCategory.LIFT, IssueUrgency.CRITICAL,
                ago(7200), ago(3600), false);
        // A critical-check signal makes an undecided issue urgent too.
        IssueFacts flagged = issue(GARAGE, IssueState.RECEIVED, null, null, ago(300), null, true);
        // Decided three hours after the report and resolved five hours after it: counted in time to triage and
        // time to close, not as open.
        IssueFacts resolved = issue(GARAGE, IssueState.RESOLVED, IssueCategory.PLUMBING, IssueUrgency.NORMAL,
                ago(20_000), ago(20_000 - 3 * 3600), false, ago(20_000 - 5 * 3600));
        // Resolved once, then reopened: its old resolution is not a time to close.
        IssueFacts reopened = issue(GARAGE, IssueState.TRIAGED, IssueCategory.OTHER, IssueUrgency.LOW,
                ago(30_000), ago(30_000 - 3 * 3600), false, ago(30_000 - 3600));
        IssueFacts cancelled = issue(GARAGE, IssueState.CANCELLED, null, null, ago(9000), null, false);
        facts.addAll(List.of(overdue, fresh, critical, flagged, resolved, reopened, cancelled));

        BuildingKpis kpis = service.get(ADMIN, A);

        assertThat(kpis.asOf()).isEqualTo(NOW);
        assertThat(kpis.total()).isEqualTo(7);
        assertThat(kpis.open()).isEqualTo(5);
        assertThat(kpis.awaitingTriage()).isEqualTo(3);
        assertThat(kpis.triageOverdue()).as("undecided for more than two minutes").isEqualTo(2);
        assertThat(kpis.urgent()).isEqualTo(2);
        assertThat(kpis.underWay()).isEqualTo(1);
        assertThat(kpis.resolved()).isEqualTo(1);
        assertThat(kpis.cancelled()).isEqualTo(1);
        // Open ages 60, 300, 600, 7200, 30000 s.
        assertThat(kpis.medianOpenAge()).contains(Duration.ofSeconds(600));
        // One, three and three hours.
        assertThat(kpis.medianTimeToTriage()).contains(Duration.ofHours(3));
        assertThat(kpis.medianTimeToClose()).as("the resolved issue only").contains(Duration.ofHours(5));
        assertThat(kpis.byState()).containsEntry(IssueState.RECEIVED, 2).containsEntry(IssueState.TRIAGED, 1).containsEntry(IssueState.IN_PROGRESS, 0)
                .hasSize(IssueState.values().length);
        assertThat(kpis.byCategory()).containsEntry(Optional.empty(), 3)
                .containsEntry(Optional.of(IssueCategory.LIFT), 1)
                .containsEntry(Optional.of(IssueCategory.OTHER), 1)
                .doesNotContainKey(Optional.of(IssueCategory.PLUMBING));
        assertThat(kpis.openByArea()).extracting(BuildingKpis.AreaCount::areaLabel, BuildingKpis.AreaCount::open)
                .containsExactlyInAnyOrder(
                        org.assertj.core.groups.Tuple.tuple("Garage level -1", 3),
                        org.assertj.core.groups.Tuple.tuple("Unit 2B", 2));
        // Urgent first, oldest first; then the oldest awaiting triage. Closed issues never.
        assertThat(kpis.attention()).containsExactly(critical, flagged, overdue, fresh);
    }

    @Test
    void attentionListsAtMostFiveIssues() {
        for (int i = 0; i < 7; i++) {
            facts.add(issue(GARAGE, IssueState.RECEIVED, null, null, ago(1000 + i), null, false));
        }
        assertThat(service.get(ADMIN, A).attention()).hasSize(BuildingKpis.ATTENTION_LIMIT);
    }

    @Test
    void aBuildingWithNoIssuesHasNoMedians() {
        BuildingKpis kpis = service.get(ADMIN, A);
        assertThat(kpis.total()).isZero();
        assertThat(kpis.medianOpenAge()).isEmpty();
        assertThat(kpis.medianTimeToTriage()).isEmpty();
        assertThat(kpis.medianTimeToClose()).isEmpty();
        assertThat(kpis.openByArea()).allSatisfy(area -> assertThat(area.open()).isZero()).hasSize(2);
    }

    @Test
    void residentsOutsidersAndRevokedAdministratorsGetNotFound() {
        facts.add(issue(GARAGE, IssueState.RECEIVED, null, null, ago(600), null, false));

        for (var user : List.of(REPORTER, NEIGHBOUR, OUTSIDER)) {
            assertThatThrownBy(() -> service.get(user, A)).as(user.value()).isInstanceOf(NotFoundException.class);
        }
        assertThatThrownBy(() -> service.get(ADMIN, B)).isInstanceOf(NotFoundException.class);

        world.revoke(ADMIN);
        assertThatThrownBy(() -> service.get(ADMIN, A)).isInstanceOf(NotFoundException.class);
    }

    private static Instant ago(long seconds) {
        return NOW.minusSeconds(seconds);
    }

    private static IssueFacts issue(Area area, IssueState state, IssueCategory category, IssueUrgency urgency,
            Instant createdAt, Instant decidedAt, boolean signal) {
        return issue(area, state, category, urgency, createdAt, decidedAt, signal, null);
    }

    private static IssueFacts issue(Area area, IssueState state, IssueCategory category, IssueUrgency urgency,
            Instant createdAt, Instant decidedAt, boolean signal, Instant resolvedAt) {
        return new IssueFacts(new IssueId(UUID.randomUUID()), area.id(), area.label(), state,
                Optional.ofNullable(category), Optional.ofNullable(urgency), createdAt, Optional.ofNullable(decidedAt),
                Optional.ofNullable(resolvedAt), signal);
    }
}
