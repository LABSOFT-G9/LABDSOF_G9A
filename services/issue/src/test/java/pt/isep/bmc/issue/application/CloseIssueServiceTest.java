package pt.isep.bmc.issue.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static pt.isep.bmc.issue.application.SharingFixtures.ADMIN;
import static pt.isep.bmc.issue.application.SharingFixtures.CLOCK;
import static pt.isep.bmc.issue.application.SharingFixtures.NOW;
import static pt.isep.bmc.issue.application.SharingFixtures.NOW_MILLIS;
import static pt.isep.bmc.issue.application.SharingFixtures.OTHER_ADMIN;
import static pt.isep.bmc.issue.application.SharingFixtures.OUTSIDER;
import static pt.isep.bmc.issue.application.SharingFixtures.REPORTER;

import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import pt.isep.bmc.issue.application.command.CloseIssueCommand;
import pt.isep.bmc.issue.application.command.CloseIssueService;
import pt.isep.bmc.issue.application.command.ClosureReceipt;
import pt.isep.bmc.issue.application.error.NotFoundException;
import pt.isep.bmc.issue.application.idempotency.IdempotencyKey;
import pt.isep.bmc.issue.application.port.out.OutboxEvent;
import pt.isep.bmc.issue.domain.dispatch.InterventionProjection;
import pt.isep.bmc.issue.domain.dispatch.InterventionState;
import pt.isep.bmc.issue.domain.event.IssueCancelled;
import pt.isep.bmc.issue.domain.event.IssueReopened;
import pt.isep.bmc.issue.domain.event.IssueResolved;
import pt.isep.bmc.issue.domain.event.IssueStateChanged;
import pt.isep.bmc.issue.domain.issue.ClosureAction;
import pt.isep.bmc.issue.domain.issue.HistoryEntryType;
import pt.isep.bmc.issue.domain.issue.Issue;
import pt.isep.bmc.issue.domain.issue.IssueState;
import pt.isep.bmc.issue.domain.issue.ReopenReason;
import pt.isep.bmc.issue.domain.issue.ResolutionKind;
import pt.isep.bmc.issue.domain.membership.UserId;
import pt.isep.bmc.issue.domain.shared.AccessDeniedException;
import pt.isep.bmc.issue.domain.shared.ForbiddenException;
import pt.isep.bmc.issue.domain.shared.InterventionEndingException;
import pt.isep.bmc.issue.domain.shared.InvalidTransitionException;
import pt.isep.bmc.issue.domain.shared.ValidationException;
import pt.isep.bmc.issue.domain.shared.VersionConflictException;

/**
 * US-09-02 at the application layer, with in-memory ports: a closure
 * decision, the issue's next version, its history entry, the intervention that
 * ends with it and its events are written together or not at all.
 */
class CloseIssueServiceTest {

    static final String REASON = "The resident confirmed by phone that the door now closes.";

    SharingFixtures world;
    InMemoryPorts ports;
    CloseIssueService service;

    @BeforeEach
    void setUp() {
        world = new SharingFixtures();
        ports = world.ports;
        service = new CloseIssueService(ports, ports, ports, ports, ports, ports, ports.closureRepository(), ports,
                ports, ports, ports.notifications(), CLOCK);
    }

    /** Puts the issue in {@code state} at {@code version}, as Dispatch's events would have. */
    Issue at(IssueState state, long version) {
        Issue issue = world.issue;
        Issue moved = Issue.restore(issue.id(), issue.buildingId(), issue.areaId(), state, version, null, null,
                issue.criticalCheckStatus(), issue.criticalRulesVersion().orElse(null), null, issue.createdAt(),
                issue.updatedAt());
        ports.issues.set(0, moved);
        return moved;
    }

    InterventionProjection intervention(InterventionState state) {
        InterventionProjection intervention = new InterventionProjection(UUID.randomUUID(), world.issue.id(), state,
                4, Optional.of("contractor-1"), NOW, NOW);
        ports.interventions.put(intervention.interventionId(), intervention);
        return intervention;
    }

    CloseIssueCommand resolve(UserId actor, String key, long version, String kind, String reason) {
        return CloseIssueCommand.resolve(actor, new IdempotencyKey(key), world.issue.id(), version, kind, reason, "c-9");
    }

    CloseIssueCommand cancel(UserId actor, String key, long version, String reason) {
        return CloseIssueCommand.cancel(actor, new IdempotencyKey(key), world.issue.id(), version, reason, "c-9");
    }

    CloseIssueCommand reopen(UserId actor, String key, long version, String code, String reason) {
        return CloseIssueCommand.reopen(actor, new IdempotencyKey(key), world.issue.id(), version, code, reason, "c-9");
    }

    Issue stored() {
        return ports.issues.getFirst();
    }

    @Test
    void aValidatedClosureWritesEverythingTogetherAndClosesTheReportedIntervention() {
        at(IssueState.AWAITING_VALIDATION, 6);
        InterventionProjection reported = intervention(InterventionState.COMPLETION_REPORTED);

        ClosureReceipt receipt = service.decide(resolve(ADMIN, "k1", 6, "validated", null));

        assertThat(receipt.state()).isEqualTo(IssueState.RESOLVED);
        assertThat(receipt.version()).isEqualTo(7);
        assertThat(receipt.replayed()).isFalse();
        assertThat(stored().state()).isEqualTo(IssueState.RESOLVED);
        assertThat(ports.closures).singleElement().satisfies(decision -> {
            assertThat(decision.action()).isEqualTo(ClosureAction.RESOLVED);
            assertThat(decision.kind()).contains(ResolutionKind.VALIDATED);
            assertThat(decision.reason()).isEmpty();
            assertThat(decision.decidedBy()).isEqualTo(ADMIN);
            assertThat(decision.decidedAt()).isEqualTo(NOW_MILLIS);
        });
        assertThat(ports.history.getLast().type()).isEqualTo(HistoryEntryType.ISSUE_RESOLVED);
        // Dispatch closes it with no event (US-09-01); Issue's copy follows here.
        assertThat(ports.interventions.get(reported.interventionId()).state()).isEqualTo(InterventionState.CLOSED);
        assertThat(ports.outbox).extracting(OutboxEvent::correlationId).containsOnly("c-9");
        assertThat(ports.outbox).extracting(row -> row.event().type())
                .containsExactly("IssueResolved", "NotificationRequested", "IssueStateChanged");
        assertThat((IssueResolved) ports.outbox.getFirst().event()).satisfies(event -> {
            assertThat(event.resolutionKind()).isEqualTo(ResolutionKind.VALIDATED);
            assertThat(event.activeInterventionId()).contains(reported.interventionId());
        });
        assertThat((IssueStateChanged) ports.outbox.get(2).event()).satisfies(event -> {
            assertThat(event.state()).isEqualTo(IssueState.RESOLVED);
            assertThat(event.dispatchable()).isFalse();
        });
    }

    @Test
    void aManualClosureNamesTheActiveInterventionForDispatchToCancelAndLeavesItsCopyToDispatchsEvents() {
        at(IssueState.SCHEDULED, 5);
        InterventionProjection booked = intervention(InterventionState.BOOKED);

        service.decide(resolve(ADMIN, "k1", 5, "manual", REASON));

        assertThat((IssueResolved) ports.outbox.getFirst().event()).satisfies(event -> {
            assertThat(event.resolutionKind()).isEqualTo(ResolutionKind.MANUAL);
            assertThat(event.activeInterventionId()).contains(booked.interventionId());
        });
        // Dispatch cancels it and says so in its own events.
        assertThat(ports.interventions.get(booked.interventionId()).state()).isEqualTo(InterventionState.BOOKED);
        assertThat(ports.closures.getFirst().reason()).hasValueSatisfying(r -> assertThat(r.value()).isEqualTo(REASON));
    }

    @Test
    void aValidatedClosureBeforeTheCompletionReportReachedTheIssueIsAConflictAndStoresNothing() {
        at(IssueState.IN_PROGRESS, 5);

        assertThatThrownBy(() -> service.decide(resolve(ADMIN, "k1", 5, "validated", null)))
                .isInstanceOf(InvalidTransitionException.class);

        assertThat(stored().state()).isEqualTo(IssueState.IN_PROGRESS);
        assertThat(ports.closures).isEmpty();
        assertThat(ports.outbox).isEmpty();
        assertThat(ports.keys).isEmpty();
    }

    @Test
    void aCancellationIsFinalAndCannotBeReopened() {
        at(IssueState.TRIAGED, 2);
        service.decide(cancel(ADMIN, "k1", 2, "Duplicate of the report about the same door."));
        assertThat(stored().state()).isEqualTo(IssueState.CANCELLED);
        assertThat(ports.outbox.getFirst().event()).isInstanceOf(IssueCancelled.class);

        assertThatThrownBy(() -> service.decide(reopen(ADMIN, "k2", 3, "closed_by_mistake", REASON)))
                .isInstanceOf(InvalidTransitionException.class);
        assertThat(ports.closures).hasSize(1);
    }

    @Test
    void aResolvedIssueGoesBackToTriageWithItsReasonCode() {
        at(IssueState.RESOLVED, 7);

        ClosureReceipt receipt = service.decide(reopen(ADMIN, "k1", 7, "problem_returned", "Water again on Monday."));

        assertThat(receipt.state()).isEqualTo(IssueState.IN_TRIAGE);
        assertThat(receipt.decision().reasonCode()).contains(ReopenReason.PROBLEM_RETURNED);
        assertThat(stored().state()).isEqualTo(IssueState.IN_TRIAGE);
        assertThat(ports.history.getLast().type()).isEqualTo(HistoryEntryType.ISSUE_REOPENED);
        assertThat((IssueReopened) ports.outbox.getFirst().event())
                .satisfies(event -> assertThat(event.reasonCode()).isEqualTo(ReopenReason.PROBLEM_RETURNED));
    }

    @Test
    void eachDecisionTellsTheFollowersButNotTheAdministratorWhoMadeIt() {
        at(IssueState.TRIAGED, 2);
        ports.subscriptionRepository().add(world.issue.id(), OTHER_ADMIN, NOW);
        ports.subscriptionRepository().add(world.issue.id(), ADMIN, NOW);

        service.decide(resolve(ADMIN, "k1", 2, "manual", REASON));
        service.decide(reopen(ADMIN, "k2", 3, "closed_by_mistake", REASON));
        service.decide(cancel(ADMIN, "k3", 4, REASON));

        assertThat(ports.notificationRequests()).satisfiesExactly(
                resolved -> {
                    assertThat(resolved.templateKey()).isEqualTo("issue.resolved");
                    assertThat(resolved.params()).containsExactlyInAnyOrderEntriesOf(Map.of(
                            "issueId", world.issue.id().toString(), "resolutionKind", "manual"));
                    assertThat(resolved.issueVersion()).isEqualTo(3);
                },
                reopened -> {
                    assertThat(reopened.templateKey()).isEqualTo("issue.reopened");
                    assertThat(reopened.params()).containsEntry("reasonCode", "closed_by_mistake");
                },
                cancelled -> {
                    assertThat(cancelled.templateKey()).isEqualTo("issue.cancelled");
                    assertThat(cancelled.params()).containsOnlyKeys("issueId");
                });
        // The reporter and the subscribed administrator; never the one who acted, and never the reason.
        assertThat(ports.notificationRequests()).allSatisfy(request -> {
            assertThat(request.recipients()).containsExactly(OTHER_ADMIN, REPORTER);
            assertThat(request.params()).doesNotContainValue(REASON);
            assertThat(request.priority()).isEqualTo("normal");
        });
        assertThat(ports.notificationRequests()).extracting(request -> request.sourceEventId())
                .containsExactly(ports.outbox.get(0).eventId().toString(), ports.outbox.get(3).eventId().toString(),
                        ports.outbox.get(6).eventId().toString());
    }

    @Test
    void reopeningWaitsForAnEarlierInterventionStillBeingCancelled() {
        at(IssueState.RESOLVED, 7);
        intervention(InterventionState.CANCELLATION_PENDING);

        assertThatThrownBy(() -> service.decide(reopen(ADMIN, "k1", 7, "work_incomplete", REASON)))
                .isInstanceOf(InterventionEndingException.class);

        assertThat(stored().state()).isEqualTo(IssueState.RESOLVED);
        assertThat(ports.closures).isEmpty();
        assertThat(ports.keys).isEmpty();
    }

    @Test
    void theSameKeyReplaysTheReceiptAndAStaleVersionIsAConflict() {
        at(IssueState.TRIAGED, 2);
        ClosureReceipt first = service.decide(resolve(ADMIN, "k1", 2, "manual", REASON));

        ClosureReceipt again = service.decide(resolve(ADMIN, "k1", 2, "manual", REASON));

        assertThat(again.replayed()).isTrue();
        assertThat(again.version()).isEqualTo(first.version());
        assertThat(ports.closures).hasSize(1);
        // The replay writes nothing: no second event, and no second notification.
        assertThat(ports.outbox).extracting(row -> row.event().type())
                .containsExactly("IssueResolved", "NotificationRequested", "IssueStateChanged");
        assertThatThrownBy(() -> service.decide(cancel(ADMIN, "k2", 2, REASON)))
                .isInstanceOf(VersionConflictException.class);
    }

    @Test
    void onlyAnAdministratorOfTheBuildingDecidesAndCheckingWhoComesFirst() {
        at(IssueState.TRIAGED, 2);

        // The reporter sees the issue: forbidden. Someone of another building does not: not found.
        assertThatThrownBy(() -> service.decide(resolve(REPORTER, "k1", 2, "manual", REASON)))
                .isInstanceOf(ForbiddenException.class);
        assertThatThrownBy(() -> service.decide(resolve(OUTSIDER, "k2", 2, "nonsense", null)))
                .isInstanceOf(AccessDeniedException.class);
        assertThatThrownBy(() -> service.decide(CloseIssueCommand.resolve(ADMIN, new IdempotencyKey("k3"),
                new pt.isep.bmc.issue.domain.issue.IssueId(UUID.randomUUID()), 1, "manual", REASON, "c-9")))
                .isInstanceOf(NotFoundException.class);
        assertThat(ports.closures).isEmpty();
    }

    @Test
    void everyInvalidFieldIsReportedTogetherBeforeTheVersionIsChecked() {
        at(IssueState.TRIAGED, 2);

        assertThatThrownBy(() -> service.decide(resolve(ADMIN, "k1", 99, "manual", "  ")))
                .isInstanceOfSatisfying(ValidationException.class, e -> assertThat(e.violations())
                        .extracting(v -> v.field() + " " + v.reason()).containsExactly("reason required"));
        assertThatThrownBy(() -> service.decide(reopen(ADMIN, "k2", 2, "bored", null)))
                .isInstanceOfSatisfying(ValidationException.class, e -> assertThat(e.violations())
                        .extracting(v -> v.field() + " " + v.reason())
                        .containsExactly("reasonCode invalid", "reason required"));
    }

    @Test
    void aFailedWriteRollsTheWholeDecisionBack() {
        at(IssueState.TRIAGED, 2);
        ports.failAppendNumber = 2; // IssueResolved is written, then IssueStateChanged fails

        assertThatThrownBy(() -> service.decide(resolve(ADMIN, "k1", 2, "manual", REASON)))
                .isInstanceOf(IllegalStateException.class);

        assertThat(stored().state()).isEqualTo(IssueState.TRIAGED);
        assertThat(ports.closures).isEmpty();
        assertThat(ports.outbox).isEmpty();
        assertThat(ports.history).hasSize(1);
    }
}
