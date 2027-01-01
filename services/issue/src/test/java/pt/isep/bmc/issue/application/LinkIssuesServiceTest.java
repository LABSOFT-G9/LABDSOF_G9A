package pt.isep.bmc.issue.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static pt.isep.bmc.issue.application.SharingFixtures.A;
import static pt.isep.bmc.issue.application.SharingFixtures.ADMIN;
import static pt.isep.bmc.issue.application.SharingFixtures.B;
import static pt.isep.bmc.issue.application.SharingFixtures.CLOCK;
import static pt.isep.bmc.issue.application.SharingFixtures.GARAGE;
import static pt.isep.bmc.issue.application.SharingFixtures.NEIGHBOUR;
import static pt.isep.bmc.issue.application.SharingFixtures.NOW;
import static pt.isep.bmc.issue.application.SharingFixtures.NOW_MILLIS;
import static pt.isep.bmc.issue.application.SharingFixtures.OUTSIDER;
import static pt.isep.bmc.issue.application.SharingFixtures.REPORTER;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import pt.isep.bmc.issue.application.command.LinkIssuesCommand;
import pt.isep.bmc.issue.application.command.LinkIssuesService;
import pt.isep.bmc.issue.application.command.LinkReceipt;
import pt.isep.bmc.issue.application.error.IdempotencyKeyReusedException;
import pt.isep.bmc.issue.application.error.NotFoundException;
import pt.isep.bmc.issue.application.idempotency.IdempotencyKey;
import pt.isep.bmc.issue.application.query.AssociationView;
import pt.isep.bmc.issue.application.query.DuplicateQueryService;
import pt.isep.bmc.issue.application.query.DuplicateReview;
import pt.isep.bmc.issue.domain.building.Area;
import pt.isep.bmc.issue.domain.building.AreaId;
import pt.isep.bmc.issue.domain.building.AreaKind;
import pt.isep.bmc.issue.domain.building.BuildingId;
import pt.isep.bmc.issue.domain.issue.AssociationAction;
import pt.isep.bmc.issue.domain.issue.AssociationStatus;
import pt.isep.bmc.issue.domain.issue.CriticalAlertsV1;
import pt.isep.bmc.issue.domain.issue.CriticalFindings;
import pt.isep.bmc.issue.domain.issue.HistoryEntryType;
import pt.isep.bmc.issue.domain.issue.Issue;
import pt.isep.bmc.issue.domain.issue.IssueHistoryEntry;
import pt.isep.bmc.issue.domain.issue.IssueId;
import pt.isep.bmc.issue.domain.membership.UserId;
import pt.isep.bmc.issue.domain.report.Report;
import pt.isep.bmc.issue.domain.report.ReportId;
import pt.isep.bmc.issue.domain.report.ReportSource;
import pt.isep.bmc.issue.domain.report.ReportText;
import pt.isep.bmc.issue.domain.shared.AccessDeniedException;
import pt.isep.bmc.issue.domain.shared.AssociationConflictException;
import pt.isep.bmc.issue.domain.shared.ForbiddenException;
import pt.isep.bmc.issue.domain.shared.VersionConflictException;

/**
 * US-05 at the application layer, with in-memory ports: the review an
 * administrator gets, and a decision about two issues written together or not
 * at all.
 */
class LinkIssuesServiceTest {

    static final String REASON = "Same door, reported by two neighbours.";
    static final String SAME_FAULT = "Garage door is stuck half open again.";
    static final Area GARAGE_B = new Area(new AreaId(UUID.randomUUID()), B, "Garage level -1", AreaKind.COMMON_AREA);

    SharingFixtures world;
    InMemoryPorts ports;
    LinkIssuesService service;
    DuplicateQueryService queries;
    IssueId issue;
    IssueId other;

    @BeforeEach
    void setUp() {
        world = new SharingFixtures();
        ports = world.ports;
        ports.areas.put(GARAGE_B.id(), GARAGE_B);
        service = new LinkIssuesService(ports, ports, ports, ports, ports.associationRepository(), ports, CLOCK);
        queries = new DuplicateQueryService(ports, ports, ports, ports, ports.duplicateReadModel(), CLOCK);
        issue = world.issue.id();
        other = received(A, GARAGE, NEIGHBOUR, SAME_FAULT);
    }

    IssueId received(BuildingId building, Area area, UserId author, String text) {
        Issue received = Issue.receive(new IssueId(UUID.randomUUID()), building, area.id(), NOW.minusSeconds(60),
                CriticalFindings.none(CriticalAlertsV1.VERSION));
        ports.issues.add(received);
        ports.history.add(IssueHistoryEntry.reportReceived(received.id(), ReportSource.RESIDENT, received.createdAt()));
        ReportId reportId = new ReportId(UUID.randomUUID());
        ports.reports.put(reportId, Report.restore(reportId, received.id(), building, area.id(), author,
                ReportText.restore(text), ReportSource.RESIDENT, received.createdAt()));
        return received.id();
    }

    static LinkIssuesCommand command(UserId actor, String key, IssueId issue, long version, IssueId other,
                                     Long otherVersion, String action) {
        return new LinkIssuesCommand(actor, new IdempotencyKey(key), issue, version, Optional.of(other),
                other.toString(), otherVersion, action, REASON);
    }

    LinkReceipt decide(String key, IssueId from, long version, IssueId to, long otherVersion, String action) {
        return service.decide(command(ADMIN, key, from, version, to, otherVersion, action));
    }

    long version(IssueId id) {
        return ports.find(id).orElseThrow().version();
    }

    List<HistoryEntryType> history(IssueId id) {
        return ports.history.stream().filter(entry -> entry.issueId().equals(id)).map(IssueHistoryEntry::type).toList();
    }

    @Test
    void aConfirmedLinkMovesBothIssuesKeepsTheirReportsAndTellsNobody() {
        Map<ReportId, Report> reports = Map.copyOf(ports.reports);

        LinkReceipt receipt = decide("k1", issue, 1, other, 1, "confirm");

        assertThat(receipt).isEqualTo(
                new LinkReceipt(issue, 2, other, 2, Optional.of(AssociationStatus.LINKED), false));
        assertThat(version(issue)).isEqualTo(2);
        assertThat(version(other)).isEqualTo(2);
        assertThat(ports.associationDecisions).singleElement().satisfies(decision -> {
            assertThat(decision.decidedBy()).isEqualTo(ADMIN);
            assertThat(decision.decidedAt()).isEqualTo(NOW_MILLIS);
        });
        assertThat(history(issue)).endsWith(HistoryEntryType.DUPLICATE_LINKED);
        assertThat(history(other)).endsWith(HistoryEntryType.DUPLICATE_LINKED);
        assertThat(ports.reports).isEqualTo(reports);
        assertThat(ports.outbox).isEmpty();
    }

    @Test
    void undoingFromTheOtherSideRemovesTheLinkAndKeepsBothDecisions() {
        decide("k1", issue, 1, other, 1, "confirm");

        LinkReceipt undone = decide("k2", other, 2, issue, 2, "undo");

        assertThat(undone.status()).isEmpty();
        assertThat(ports.associations).isEmpty();
        assertThat(ports.associationDecisions).extracting(d -> d.action())
                .containsExactly(AssociationAction.CONFIRM, AssociationAction.UNDO);
        assertThat(history(issue)).endsWith(HistoryEntryType.DUPLICATE_LINKED, HistoryEntryType.DUPLICATE_UNDONE);
        // Undone, so it can be decided again, and is suggested again.
        assertThat(queries.review(ADMIN, issue).candidates()).hasSize(1);
        assertThat(decide("k3", issue, 3, other, 3, "reject").status()).contains(AssociationStatus.REJECTED);
    }

    @Test
    void aRepeatedRequestReturnsTheFirstReceiptAndAnotherOneWithItsKeyIsRefused() {
        LinkReceipt first = decide("k1", issue, 1, other, 1, "confirm");

        LinkReceipt again = decide("k1", issue, 1, other, 1, "confirm");

        assertThat(again).isEqualTo(
                new LinkReceipt(issue, first.version(), other, first.otherVersion(), first.status(), true));
        assertThat(ports.associationDecisions).hasSize(1);
        assertThat(version(issue)).isEqualTo(2);
        assertThatThrownBy(() -> decide("k1", issue, 1, other, 1, "reject"))
                .isInstanceOf(IdempotencyKeyReusedException.class);

        // Repeated after the administrator lost the building: refused like any new request.
        world.revoke(ADMIN);
        assertThatThrownBy(() -> decide("k1", issue, 1, other, 1, "confirm")).isInstanceOf(AccessDeniedException.class);
    }

    @Test
    void repeatedStaleOrConflictingDecisionsStoreNothing() {
        decide("k1", issue, 1, other, 1, "confirm");
        int entries = ports.history.size();

        // The same decision again from the page before it, on either side.
        assertThatThrownBy(() -> decide("k2", issue, 1, other, 1, "confirm")).isInstanceOf(VersionConflictException.class);
        assertThatThrownBy(() -> decide("k3", issue, 2, other, 1, "undo")).isInstanceOf(VersionConflictException.class);
        assertThatThrownBy(() -> decide("k4", other, 2, issue, 2, "confirm"))
                .isInstanceOf(AssociationConflictException.class);

        assertThat(ports.associationDecisions).hasSize(1);
        assertThat(ports.history).hasSize(entries);
        assertThat(version(issue)).isEqualTo(2);
        assertThat(ports.keys).hasSize(1);
    }

    @Test
    void aFailureHalfwayLeavesNeitherIssueChanged() {
        ports.failHistoryNumber = 2;

        assertThatThrownBy(() -> decide("k1", issue, 1, other, 1, "confirm")).isInstanceOf(IllegalStateException.class);

        assertThat(version(issue)).isEqualTo(1);
        assertThat(version(other)).isEqualTo(1);
        assertThat(ports.associations).isEmpty();
        assertThat(ports.associationDecisions).isEmpty();
        assertThat(ports.keys).isEmpty();
    }

    @Test
    void onlyAnAdministratorOfTheBuildingReviewsOrDecides() {
        assertThatThrownBy(() -> service.decide(command(REPORTER, "k1", issue, 1, other, 1L, "confirm")))
                .isInstanceOf(ForbiddenException.class);
        assertThatThrownBy(() -> service.decide(command(OUTSIDER, "k1", issue, 1, other, 1L, "confirm")))
                .isInstanceOf(AccessDeniedException.class);
        assertThatThrownBy(() -> queries.review(REPORTER, issue)).isInstanceOf(ForbiddenException.class);
        assertThatThrownBy(() -> queries.review(OUTSIDER, issue)).isInstanceOf(AccessDeniedException.class);
        assertThatThrownBy(() -> queries.review(ADMIN, new IssueId(UUID.randomUUID())))
                .isInstanceOf(NotFoundException.class);
        assertThat(ports.associationDecisions).isEmpty();
    }

    @Test
    void theSameTextInAnotherBuildingIsNeverSuggestedNorLinked() {
        IssueId elsewhere = received(B, GARAGE_B, OUTSIDER, SAME_FAULT);

        assertThat(queries.review(ADMIN, issue).candidates()).extracting(c -> c.issue().id()).containsExactly(other);
        assertThatThrownBy(() -> decide("k1", issue, 1, elsewhere, 1, "confirm"))
                .isInstanceOf(AccessDeniedException.class);
        assertThat(version(elsewhere)).isEqualTo(1);
    }

    @Test
    void theReviewShowsWhatIsSuggestedUntilItIsDecided() {
        DuplicateReview before = queries.review(ADMIN, issue);
        assertThat(before.subject().version()).isEqualTo(1);
        assertThat(before.candidates()).singleElement()
                .satisfies(candidate -> assertThat(candidate.sharedWords()).contains("door", "half", "open"));
        assertThat(before.associations()).isEmpty();

        decide("k1", issue, 1, other, 1, "reject");

        for (IssueId side : List.of(issue, other)) {
            DuplicateReview after = queries.review(ADMIN, side);
            assertThat(after.candidates()).isEmpty();
            assertThat(after.associations()).extracting(AssociationView::status)
                    .containsExactly(AssociationStatus.REJECTED);
            assertThat(after.associations().getFirst().version()).isEqualTo(2);
        }
    }
}
