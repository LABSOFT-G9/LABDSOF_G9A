package pt.isep.bmc.issue.domain;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import pt.isep.bmc.issue.domain.building.BuildingId;
import pt.isep.bmc.issue.domain.dispatch.InterventionProjection;
import pt.isep.bmc.issue.domain.dispatch.InterventionState;
import pt.isep.bmc.issue.domain.event.IssueCancelled;
import pt.isep.bmc.issue.domain.event.IssueReopened;
import pt.isep.bmc.issue.domain.event.IssueResolved;
import pt.isep.bmc.issue.domain.event.IssueStateChanged;
import pt.isep.bmc.issue.domain.issue.ClosureAction;
import pt.isep.bmc.issue.domain.issue.ClosureDecision;
import pt.isep.bmc.issue.domain.issue.CriticalCheckStatus;
import pt.isep.bmc.issue.domain.issue.HistoryEntryType;
import pt.isep.bmc.issue.domain.issue.HistoryVisibility;
import pt.isep.bmc.issue.domain.issue.Issue;
import pt.isep.bmc.issue.domain.issue.IssueCategory;
import pt.isep.bmc.issue.domain.issue.IssueClosing;
import pt.isep.bmc.issue.domain.issue.IssueClosing.ClosingOutcome;
import pt.isep.bmc.issue.domain.issue.IssueState;
import pt.isep.bmc.issue.domain.issue.IssueUrgency;
import pt.isep.bmc.issue.domain.issue.ReopenReason;
import pt.isep.bmc.issue.domain.issue.ResolutionKind;
import pt.isep.bmc.issue.domain.membership.BuildingAccess;
import pt.isep.bmc.issue.domain.membership.MembershipRole;
import pt.isep.bmc.issue.domain.membership.UserId;
import pt.isep.bmc.issue.domain.shared.AccessDeniedException;
import pt.isep.bmc.issue.domain.shared.FieldViolation;
import pt.isep.bmc.issue.domain.shared.ForbiddenException;
import pt.isep.bmc.issue.domain.shared.InterventionEndingException;
import pt.isep.bmc.issue.domain.shared.InvalidTransitionException;
import pt.isep.bmc.issue.domain.shared.ValidationException;
import pt.isep.bmc.issue.domain.shared.VersionConflictException;

/**
 * US-09-02: from which states an issue is resolved, cancelled or reopened, in
 * which order the checks run, and what each decision produces.
 */
class IssueClosingTest {

    static final Instant NOW = BuildingAccessTest.NOW;
    static final UserId ME = BuildingAccessTest.ME;
    static final BuildingId A = BuildingAccessTest.A;
    static final BuildingId B = BuildingAccessTest.B;
    static final String REASON = "Closed after the caretaker checked the door.";
    static final String AREA = "Garage level -1";

    static BuildingAccess access(BuildingId building, MembershipRole role) {
        return BuildingAccess.of(ME, List.of(BuildingAccessTest.active(ME, building, role)), NOW);
    }

    static final BuildingAccess ADMIN = access(A, MembershipRole.ADMINISTRATOR);

    static Issue in(IssueState state) {
        return Issue.restore(IssueTest.ID, A, IssueTest.AREA, state, 5, IssueCategory.PLUMBING, IssueUrgency.HIGH,
                CriticalCheckStatus.PENDING, IssueTest.CREATED, IssueTest.CREATED);
    }

    static InterventionProjection intervention(InterventionState state) {
        return new InterventionProjection(UUID.randomUUID(), IssueTest.ID, state, 3, Optional.empty(), NOW, NOW);
    }

    static ClosingOutcome resolve(Issue issue, String kind, String reason, List<InterventionProjection> known) {
        return IssueClosing.resolve(ADMIN, issue, false, issue.version(), kind, reason, known, 9, AREA, NOW);
    }

    static ClosingOutcome cancel(Issue issue, List<InterventionProjection> known) {
        return IssueClosing.cancel(ADMIN, issue, false, issue.version(), REASON, known, 9, AREA, NOW);
    }

    static ClosingOutcome reopen(Issue issue, String code, List<InterventionProjection> known) {
        return IssueClosing.reopen(ADMIN, issue, false, issue.version(), code, REASON, known, 9, AREA, NOW);
    }

    static List<FieldViolation> violations(Runnable decision) {
        try {
            decision.run();
        } catch (ValidationException invalid) {
            return invalid.violations();
        }
        throw new AssertionError("expected the decision to be refused");
    }

    @Test
    void validatedClosureOnlyFromAwaitingValidationManualClosureAndCancellationFromAnyOpenState() {
        for (IssueState state : IssueState.values()) {
            Issue issue = in(state);
            boolean validated = state == IssueState.AWAITING_VALIDATION;
            boolean open = state.isOpen();
            assertThat(allowed(() -> resolve(issue, "validated", null, List.of()))).as("validated from " + state)
                    .isEqualTo(validated);
            assertThat(allowed(() -> resolve(issue, "manual", REASON, List.of()))).as("manual from " + state)
                    .isEqualTo(open);
            assertThat(allowed(() -> cancel(issue, List.of()))).as("cancel from " + state).isEqualTo(open);
            assertThat(allowed(() -> reopen(issue, "other", List.of()))).as("reopen from " + state)
                    .isEqualTo(state == IssueState.RESOLVED);
        }
    }

    static boolean allowed(Runnable decision) {
        try {
            decision.run();
            return true;
        } catch (InvalidTransitionException refused) {
            return false;
        }
    }

    @Test
    void aValidatedClosureProducesTheDecisionItsPublicEntryAndItsEvents() {
        InterventionProjection reported = intervention(InterventionState.COMPLETION_REPORTED);
        ClosingOutcome outcome = resolve(in(IssueState.AWAITING_VALIDATION), "validated", null, List.of(reported));

        assertThat(outcome.issue().state()).isEqualTo(IssueState.RESOLVED);
        assertThat(outcome.issue().version()).isEqualTo(6);
        // Category and urgency stay as decided.
        assertThat(outcome.issue().category()).contains(IssueCategory.PLUMBING);
        ClosureDecision decision = outcome.decision();
        assertThat(decision.action()).isEqualTo(ClosureAction.RESOLVED);
        assertThat(decision.kind()).contains(ResolutionKind.VALIDATED);
        assertThat(decision.reason()).isEmpty();
        assertThat(decision.decidedBy()).isEqualTo(ME);
        assertThat(decision.resultingVersion()).isEqualTo(6);
        assertThat(outcome.history().type()).isEqualTo(HistoryEntryType.ISSUE_RESOLVED);
        assertThat(outcome.history().visibility()).isEqualTo(HistoryVisibility.PUBLIC);
        assertThat(outcome.history().sequence()).isEqualTo(9);
        assertThat(outcome.history().issueVersion()).isEqualTo(6);
        assertThat(outcome.events()).containsExactly(
                new IssueResolved(IssueTest.ID, A, 6, ResolutionKind.VALIDATED, Optional.of(reported.interventionId()),
                        NOW),
                new IssueStateChanged(IssueTest.ID, A, IssueState.RESOLVED, 6, false,
                        Optional.of(IssueCategory.PLUMBING), Optional.of(IssueUrgency.HIGH), AREA, Optional.empty(), NOW));
        // Dispatch closes a reported intervention with the issue and sends no event: Issue's copy follows.
        assertThat(outcome.endedIntervention()).hasValueSatisfying(ended -> {
            assertThat(ended.interventionId()).isEqualTo(reported.interventionId());
            assertThat(ended.state()).isEqualTo(InterventionState.CLOSED);
            assertThat(ended.lastVersion()).isEqualTo(reported.lastVersion());
        });
    }

    @Test
    void anInterventionDispatchMustCancelIsNamedButLeftToItsEvents() {
        InterventionProjection booked = intervention(InterventionState.BOOKED);
        InterventionProjection declined = intervention(InterventionState.DECLINED);

        ClosingOutcome resolved = resolve(in(IssueState.SCHEDULED), "manual", REASON, List.of(declined, booked));
        ClosingOutcome cancelled = cancel(in(IssueState.SCHEDULED), List.of(declined, booked));

        assertThat(((IssueResolved) resolved.events().getFirst()).activeInterventionId())
                .contains(booked.interventionId());
        assertThat(((IssueCancelled) cancelled.events().getFirst()).activeInterventionId())
                .contains(booked.interventionId());
        assertThat(resolved.endedIntervention()).isEmpty();
        assertThat(cancelled.endedIntervention()).isEmpty();
        // With none active, the event names none.
        assertThat(((IssueResolved) resolve(in(IssueState.TRIAGED), "manual", REASON, List.of(declined))
                .events().getFirst()).activeInterventionId()).isEmpty();
    }

    @Test
    void aReopenedIssueIsBackInTriageWithItsCodeAndStaysUndispatchableUntilTriagedAgain() {
        ClosingOutcome outcome = reopen(in(IssueState.RESOLVED), "work_incomplete",
                List.of(intervention(InterventionState.CLOSED)));

        assertThat(outcome.issue().state()).isEqualTo(IssueState.IN_TRIAGE);
        assertThat(outcome.decision().reasonCode()).contains(ReopenReason.WORK_INCOMPLETE);
        assertThat(outcome.history().type()).isEqualTo(HistoryEntryType.ISSUE_REOPENED);
        assertThat(outcome.events().getFirst())
                .isEqualTo(new IssueReopened(IssueTest.ID, A, 6, ReopenReason.WORK_INCOMPLETE, NOW));
        assertThat(((IssueStateChanged) outcome.events().get(1)).dispatchable()).isFalse();
    }

    @Test
    void reopeningIsRefusedWhileAnEarlierInterventionIsStillBeingCancelled() {
        assertThatThrownBy(() -> reopen(in(IssueState.RESOLVED), "other",
                List.of(intervention(InterventionState.CANCELLATION_PENDING))))
                .isInstanceOf(InterventionEndingException.class)
                .hasFieldOrPropertyWithValue("code", "INTERVENTION_ENDING");
        // A cancelled issue is refused as a transition first, whatever its interventions.
        assertThatThrownBy(() -> reopen(in(IssueState.CANCELLED), "other",
                List.of(intervention(InterventionState.CANCELLATION_PENDING))))
                .isInstanceOf(InvalidTransitionException.class);
    }

    @Test
    void theRequiredFieldsAreCheckedTogether() {
        Issue triaged = in(IssueState.TRIAGED);
        assertThat(violations(() -> resolve(triaged, null, null, List.of())))
                .containsExactly(new FieldViolation("kind", "required"), new FieldViolation("reason", "required"));
        assertThat(violations(() -> resolve(triaged, "automatic", REASON, List.of())))
                .containsExactly(new FieldViolation("kind", "invalid"));
        assertThat(violations(() -> resolve(triaged, "manual", " ", List.of())))
                .containsExactly(new FieldViolation("reason", "required"));
        assertThat(violations(() -> resolve(in(IssueState.AWAITING_VALIDATION), "validated", "x".repeat(501),
                List.of()))).containsExactly(new FieldViolation("reason", "too_long"));
        assertThat(violations(() -> IssueClosing.cancel(ADMIN, triaged, false, 5, "bad\u0007", List.of(), 9, AREA,
                NOW))).containsExactly(new FieldViolation("reason", "invalid_characters"));
        assertThat(violations(() -> IssueClosing.reopen(ADMIN, in(IssueState.RESOLVED), false, 5, null, null,
                List.of(), 9, AREA, NOW)))
                .containsExactly(new FieldViolation("reasonCode", "required"), new FieldViolation("reason", "required"));
    }

    @Test
    void whoMayActIsCheckedFirstThenTheFieldsThenTheVersionThenTheState() {
        Issue resolved = in(IssueState.RESOLVED);
        // Cannot see it: 404 even with nonsense fields. Sees it as its reporter, not an administrator: 403.
        assertThatThrownBy(() -> IssueClosing.resolve(access(B, MembershipRole.ADMINISTRATOR), resolved, false, 1,
                "nonsense", null, List.of(), 9, AREA, NOW)).isInstanceOf(AccessDeniedException.class);
        assertThatThrownBy(() -> IssueClosing.resolve(access(A, MembershipRole.RESIDENT), resolved, true, 1,
                "nonsense", null, List.of(), 9, AREA, NOW)).isInstanceOf(ForbiddenException.class);
        // Fields before the version, the version before the state.
        assertThatThrownBy(() -> IssueClosing.resolve(ADMIN, resolved, false, 1, "nonsense", REASON, List.of(), 9,
                AREA, NOW)).isInstanceOf(ValidationException.class);
        assertThatThrownBy(() -> IssueClosing.resolve(ADMIN, resolved, false, 1, "manual", REASON, List.of(), 9,
                AREA, NOW)).isInstanceOf(VersionConflictException.class);
        assertThatThrownBy(() -> IssueClosing.resolve(ADMIN, resolved, false, 5, "manual", REASON, List.of(), 9,
                AREA, NOW)).isInstanceOf(InvalidTransitionException.class);
    }

    @Test
    void theReasonIsNeverPrinted() {
        ClosingOutcome outcome = cancel(in(IssueState.TRIAGED), List.of());
        assertThat(outcome.decision().toString()).doesNotContain("caretaker");
        assertThat(outcome.events().toString()).doesNotContain("caretaker");
    }
}
