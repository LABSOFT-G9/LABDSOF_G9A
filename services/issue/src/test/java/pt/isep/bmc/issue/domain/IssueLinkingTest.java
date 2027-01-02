package pt.isep.bmc.issue.domain;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import pt.isep.bmc.issue.domain.building.AreaId;
import pt.isep.bmc.issue.domain.building.BuildingId;
import pt.isep.bmc.issue.domain.issue.AssociationAction;
import pt.isep.bmc.issue.domain.issue.AssociationStatus;
import pt.isep.bmc.issue.domain.issue.CriticalCheckStatus;
import pt.isep.bmc.issue.domain.issue.HistoryEntryType;
import pt.isep.bmc.issue.domain.issue.HistoryVisibility;
import pt.isep.bmc.issue.domain.issue.Issue;
import pt.isep.bmc.issue.domain.issue.IssueCategory;
import pt.isep.bmc.issue.domain.issue.IssueHistoryEntry;
import pt.isep.bmc.issue.domain.issue.IssueId;
import pt.isep.bmc.issue.domain.issue.IssueLinking;
import pt.isep.bmc.issue.domain.issue.IssueLinking.LinkingOutcome;
import pt.isep.bmc.issue.domain.issue.IssuePair;
import pt.isep.bmc.issue.domain.issue.IssueState;
import pt.isep.bmc.issue.domain.issue.IssueUrgency;
import pt.isep.bmc.issue.domain.membership.BuildingAccess;
import pt.isep.bmc.issue.domain.membership.MembershipRole;
import pt.isep.bmc.issue.domain.shared.AccessDeniedException;
import pt.isep.bmc.issue.domain.shared.AssociationConflictException;
import pt.isep.bmc.issue.domain.shared.FieldViolation;
import pt.isep.bmc.issue.domain.shared.ForbiddenException;
import pt.isep.bmc.issue.domain.shared.ValidationException;
import pt.isep.bmc.issue.domain.shared.VersionConflictException;

/** US-05: who may link two issues, in which order the checks run, and what a decision produces. */
class IssueLinkingTest {

    static final Instant NOW = BuildingAccessTest.NOW;
    static final BuildingId A = BuildingAccessTest.A;
    static final BuildingId B = BuildingAccessTest.B;
    static final String REASON = "Both describe the leak above space 12.";
    static final BuildingAccess ADMIN = IssueClosingTest.access(A, MembershipRole.ADMINISTRATOR);

    static Issue issue(BuildingId building, IssueState state, long version) {
        return Issue.restore(new IssueId(UUID.randomUUID()), building, new AreaId(UUID.randomUUID()), state, version,
                IssueCategory.PLUMBING, IssueUrgency.HIGH, CriticalCheckStatus.COMPLETED, "critical-alerts-v1", null,
                NOW.minusSeconds(600), NOW.minusSeconds(300));
    }

    static LinkingOutcome decide(BuildingAccess access, Issue issue, Issue other, long version, Long otherVersion,
                                 String action, String reason, AssociationStatus current) {
        return IssueLinking.decide(access, issue, false, Optional.of(other.id()), other.id().toString(),
                Optional.of(other), version, otherVersion, action, reason, Optional.ofNullable(current), 4, 9, NOW);
    }

    @ParameterizedTest
    @EnumSource(IssueState.class)
    void confirmingLinksBothIssuesAndChangesNothingElseAboutThem(IssueState state) {
        Issue issue = issue(A, state, 3);
        Issue other = issue(A, IssueState.TRIAGED, 7);

        LinkingOutcome outcome = decide(ADMIN, issue, other, 3, 7L, "confirm", "  " + REASON + " ", null);

        assertThat(outcome.issue().version()).isEqualTo(4);
        assertThat(outcome.other().version()).isEqualTo(8);
        assertThat(outcome.issue().state()).isEqualTo(state);
        assertThat(outcome.other().state()).isEqualTo(IssueState.TRIAGED);
        assertThat(outcome.other().urgency()).contains(IssueUrgency.HIGH);
        assertThat(outcome.other().category()).contains(IssueCategory.PLUMBING);
        assertThat(outcome.decision()).satisfies(decision -> {
            assertThat(decision.pair()).isEqualTo(IssuePair.of(other.id(), issue.id()));
            assertThat(decision.versionOf(issue.id())).isEqualTo(4);
            assertThat(decision.versionOf(other.id())).isEqualTo(8);
            assertThat(decision.otherThan(issue.id())).isEqualTo(other.id());
            assertThat(decision.action()).isEqualTo(AssociationAction.CONFIRM);
            assertThat(decision.resultingStatus()).contains(AssociationStatus.LINKED);
            assertThat(decision.reason().value()).isEqualTo(REASON);
            assertThat(decision.decidedBy()).isEqualTo(BuildingAccessTest.ME);
            assertThat(decision.toString()).doesNotContain("leak");
        });
        assertThat(outcome.history()).extracting(IssueHistoryEntry::issueId).containsExactly(issue.id(), other.id());
        assertThat(outcome.history()).extracting(IssueHistoryEntry::sequence).containsExactly(4, 9);
        assertThat(outcome.history()).allSatisfy(entry -> {
            assertThat(entry.type()).isEqualTo(HistoryEntryType.DUPLICATE_LINKED);
            assertThat(entry.visibility()).isEqualTo(HistoryVisibility.INTERNAL);
        });
    }

    @Test
    void thePairIsTheSameWhicheverIssueItIsDecidedFrom() {
        Issue one = issue(A, IssueState.RECEIVED, 1);
        Issue two = issue(A, IssueState.RECEIVED, 1);

        assertThat(decide(ADMIN, one, two, 1, 1L, "reject", REASON, null).decision())
                .isEqualTo(decide(ADMIN, two, one, 1, 1L, "reject", REASON, null).decision());
        assertThatThrownBy(() -> IssuePair.of(one.id(), one.id())).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void aDecidedPairIsUndoneBeforeItIsDecidedAgain() {
        Issue one = issue(A, IssueState.RECEIVED, 1);
        Issue two = issue(A, IssueState.RECEIVED, 1);

        for (AssociationStatus current : AssociationStatus.values()) {
            for (String action : List.of("confirm", "reject")) {
                assertThatThrownBy(() -> decide(ADMIN, one, two, 1, 1L, action, REASON, current))
                        .isInstanceOfSatisfying(AssociationConflictException.class,
                                e -> assertThat(e.currentStatus()).isEqualTo(current.value()));
            }
            assertThat(decide(ADMIN, one, two, 1, 1L, "undo", REASON, current).decision().resultingStatus()).isEmpty();
        }
        assertThatThrownBy(() -> decide(ADMIN, one, two, 1, 1L, "undo", REASON, null))
                .isInstanceOfSatisfying(AssociationConflictException.class,
                        e -> assertThat(e.currentStatus()).isNull());
    }

    @Test
    void onlyAnAdministratorOfTheBuildingDecidesAndIsToldNothingBeforeThat() {
        Issue one = issue(A, IssueState.RECEIVED, 5);
        Issue two = issue(A, IssueState.RECEIVED, 5);
        // Everything else about the request is wrong too: who may act is checked first.
        assertThatThrownBy(() -> decide(IssueClosingTest.access(B, MembershipRole.ADMINISTRATOR), one, two, 1, null,
                "merge", null, null)).isInstanceOf(AccessDeniedException.class);
        assertThatThrownBy(() -> IssueLinking.decide(IssueClosingTest.access(A, MembershipRole.RESIDENT), one, true,
                Optional.empty(), null, Optional.empty(), 1, null, "merge", null, Optional.empty(), 1, 1, NOW))
                .isInstanceOf(ForbiddenException.class);
    }

    @Test
    void anIssueOfAnotherBuildingAndAnUnknownOneAreAnsweredAlike() {
        Issue one = issue(A, IssueState.RECEIVED, 1);
        Issue elsewhere = issue(B, IssueState.RECEIVED, 6);
        IssueId unknown = new IssueId(UUID.randomUUID());

        // Its version is wrong as well, and the answer does not say so.
        assertThatThrownBy(() -> decide(ADMIN, one, elsewhere, 1, 1L, "confirm", REASON, null))
                .isInstanceOf(AccessDeniedException.class);
        assertThatThrownBy(() -> IssueLinking.decide(ADMIN, one, false, Optional.of(unknown), unknown.toString(),
                Optional.empty(), 1, 1L, "confirm", REASON, Optional.empty(), 1, 1, NOW))
                .isInstanceOf(AccessDeniedException.class);
    }

    @Test
    void everyInvalidFieldIsReportedAtOnce() {
        Issue one = issue(A, IssueState.RECEIVED, 1);

        assertThatThrownBy(() -> IssueLinking.decide(ADMIN, one, false, Optional.empty(), null, Optional.empty(), 1,
                null, " ", null, Optional.empty(), 1, 1, NOW))
                .isInstanceOfSatisfying(ValidationException.class, e -> assertThat(e.violations()).containsExactly(
                        new FieldViolation("otherIssueId", "required"),
                        new FieldViolation("otherVersion", "required"),
                        new FieldViolation("action", "required"),
                        new FieldViolation("reason", "required")));
        assertThatThrownBy(() -> IssueLinking.decide(ADMIN, one, false, Optional.empty(), "17", Optional.empty(), 1,
                0L, "merge", "x".repeat(501), Optional.empty(), 1, 1, NOW))
                .isInstanceOfSatisfying(ValidationException.class, e -> assertThat(e.violations()).containsExactly(
                        new FieldViolation("otherIssueId", "invalid_format"),
                        new FieldViolation("otherVersion", "out_of_range"),
                        new FieldViolation("action", "invalid"),
                        new FieldViolation("reason", "too_long")));
        assertThatThrownBy(() -> decide(ADMIN, one, one, 1, 1L, "confirm", REASON, null))
                .isInstanceOfSatisfying(ValidationException.class, e -> assertThat(e.violations())
                        .containsExactly(new FieldViolation("otherIssueId", "same_issue")));
    }

    @Test
    void aStaleVersionOfEitherIssueIsRefusedBeforeWhatIsDecided() {
        Issue one = issue(A, IssueState.RECEIVED, 2);
        Issue two = issue(A, IssueState.TRIAGED, 5);

        assertThatThrownBy(() -> decide(ADMIN, one, two, 1, 5L, "confirm", REASON, AssociationStatus.LINKED))
                .isInstanceOfSatisfying(VersionConflictException.class,
                        e -> assertThat(e.currentVersion()).isEqualTo(2));
        assertThatThrownBy(() -> decide(ADMIN, one, two, 2, 4L, "confirm", REASON, AssociationStatus.LINKED))
                .isInstanceOfSatisfying(VersionConflictException.class,
                        e -> assertThat(e.currentVersion()).isEqualTo(5));
    }
}
