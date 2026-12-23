package pt.isep.bmc.issue.domain;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.entry;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Supplier;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.ValueSource;
import pt.isep.bmc.issue.domain.building.BuildingId;
import pt.isep.bmc.issue.domain.dispatch.DispatchEvent;
import pt.isep.bmc.issue.domain.dispatch.DispatchEventRecord;
import pt.isep.bmc.issue.domain.dispatch.DispatchEventType;
import pt.isep.bmc.issue.domain.dispatch.InterventionState;
import pt.isep.bmc.issue.domain.event.IssueStateChanged;
import pt.isep.bmc.issue.domain.event.IssueSummaryPublished;
import pt.isep.bmc.issue.domain.event.IssueTriaged;
import pt.isep.bmc.issue.domain.event.NotificationRequested;
import pt.isep.bmc.issue.domain.event.ReportSubmitted;
import pt.isep.bmc.issue.domain.issue.CriticalCheckStatus;
import pt.isep.bmc.issue.domain.issue.Issue;
import pt.isep.bmc.issue.domain.issue.IssueCategory;
import pt.isep.bmc.issue.domain.issue.IssueState;
import pt.isep.bmc.issue.domain.issue.IssueUrgency;
import pt.isep.bmc.issue.domain.issue.SummaryId;
import pt.isep.bmc.issue.domain.membership.Membership;
import pt.isep.bmc.issue.domain.membership.MembershipId;
import pt.isep.bmc.issue.domain.membership.MembershipRole;
import pt.isep.bmc.issue.domain.membership.MembershipStatus;
import pt.isep.bmc.issue.domain.membership.UserId;
import pt.isep.bmc.issue.domain.notification.Audience;
import pt.isep.bmc.issue.domain.notification.IssueNotifications;
import pt.isep.bmc.issue.domain.report.ReportId;

/**
 * US-10-03: who Issue asks Notification to tell, about what, and with which
 * params. Recipients follow today's memberships and what each person may see;
 * params never carry text.
 */
class IssueNotificationsTest {

    static final Instant NOW = Instant.parse("2026-11-29T10:00:00Z");
    static final BuildingId BUILDING = IssueTest.BUILDING;
    static final BuildingId OTHER_BUILDING = new BuildingId(UUID.randomUUID());
    static final UUID INTERVENTION = UUID.fromString("0199f2a0-0000-7000-8000-0000000d0001");
    static final String SOURCE = "0199f2a0-0000-7000-8000-0000000e0001";

    static final UserId ADMIN = new UserId("admin-a");
    static final UserId OTHER_ADMIN = new UserId("admin-a2");
    static final UserId REPORTER = new UserId("resident-a1");
    static final UserId NEIGHBOUR = new UserId("resident-a2");
    static final UserId SUBSCRIBED_NEIGHBOUR = new UserId("resident-a3");
    static final UserId FORMER_RESIDENT = new UserId("resident-gone");
    static final UserId OUTSIDER = new UserId("resident-b1");

    final List<Membership> memberships = new ArrayList<>(List.of(
            membership(ADMIN, BUILDING, MembershipRole.ADMINISTRATOR, MembershipStatus.ACTIVE),
            membership(OTHER_ADMIN, BUILDING, MembershipRole.ADMINISTRATOR, MembershipStatus.ACTIVE),
            membership(REPORTER, BUILDING, MembershipRole.RESIDENT, MembershipStatus.ACTIVE),
            membership(NEIGHBOUR, BUILDING, MembershipRole.RESIDENT, MembershipStatus.ACTIVE),
            membership(SUBSCRIBED_NEIGHBOUR, BUILDING, MembershipRole.RESIDENT, MembershipStatus.ACTIVE),
            membership(FORMER_RESIDENT, BUILDING, MembershipRole.RESIDENT, MembershipStatus.REVOKED),
            membership(OUTSIDER, OTHER_BUILDING, MembershipRole.RESIDENT, MembershipStatus.ACTIVE)));
    final List<UserId> subscribers =
            new ArrayList<>(List.of(SUBSCRIBED_NEIGHBOUR, FORMER_RESIDENT, OUTSIDER, OTHER_ADMIN));

    static Membership membership(UserId user, BuildingId building, MembershipRole role, MembershipStatus status) {
        return new Membership(new MembershipId(UUID.randomUUID()), user, building, role, status,
                Instant.parse("2026-01-01T00:00:00Z"), null, 1);
    }

    static Issue issue(IssueState state, long version, boolean published) {
        boolean decided = state != IssueState.RECEIVED && state != IssueState.IN_TRIAGE;
        return Issue.restore(IssueTest.ID, BUILDING, IssueTest.AREA, state, version,
                decided ? IssueCategory.PLUMBING : null, decided ? IssueUrgency.HIGH : null,
                CriticalCheckStatus.COMPLETED, "critical-alerts-v1",
                published ? new SummaryId(UUID.randomUUID()) : null, IssueTest.CREATED, IssueTest.LATER);
    }

    Supplier<Audience> audience(Issue issue) {
        return () -> Audience.of(issue, memberships, List.of(REPORTER), subscribers, NOW);
    }

    // --- Audience ---

    @Test
    void followersAreTheReportersAndTheSubscribersWhoMayStillSeeTheIssue() {
        Audience unpublished = Audience.of(issue(IssueState.TRIAGED, 2, false), memberships, List.of(REPORTER),
                subscribers, NOW);
        // A resident sees an issue only once it is published; an administrator always does.
        assertThat(unpublished.followers()).containsExactly(OTHER_ADMIN, REPORTER);

        Audience published = Audience.of(issue(IssueState.TRIAGED, 3, true), memberships, List.of(REPORTER),
                subscribers, NOW);
        // The former resident and the resident of another building keep their rows, and are still left out.
        assertThat(published.followers()).containsExactly(OTHER_ADMIN, REPORTER, SUBSCRIBED_NEIGHBOUR);
        assertThat(published.administrators()).containsExactly(ADMIN, OTHER_ADMIN);
        assertThat(published.residents()).containsExactly(REPORTER, NEIGHBOUR, SUBSCRIBED_NEIGHBOUR);
    }

    @Test
    void aReporterWhoLeftTheBuildingStillFollowsTheirOwnIssue() {
        // BuildingAccess.canViewIssue: the author of a report always sees its issue.
        memberships.removeIf(m -> m.userId().equals(REPORTER));
        Audience audience = Audience.of(issue(IssueState.TRIAGED, 2, false), memberships, List.of(REPORTER),
                List.of(), NOW);
        assertThat(audience.followers()).containsExactly(REPORTER);
    }

    @Test
    void aMembershipOutsideItsValidityCountsAsNone() {
        memberships.add(new Membership(new MembershipId(UUID.randomUUID()), new UserId("resident-later"), BUILDING,
                MembershipRole.RESIDENT, MembershipStatus.ACTIVE, NOW.plusSeconds(3600), null, 1));
        memberships.add(new Membership(new MembershipId(UUID.randomUUID()), new UserId("admin-expired"), BUILDING,
                MembershipRole.ADMINISTRATOR, MembershipStatus.ACTIVE, Instant.parse("2026-01-01T00:00:00Z"),
                NOW, 1));
        Audience audience = Audience.of(issue(IssueState.TRIAGED, 2, true), memberships, List.of(), List.of(), NOW);
        assertThat(audience.residents()).doesNotContain(new UserId("resident-later"));
        assertThat(audience.administrators()).doesNotContain(new UserId("admin-expired"));
    }

    // --- Issue's own events ---

    @Test
    void aReportIsReceiptedToItsAuthorAndAnnouncedToTheBuildingsAdministratorsByIdOnly() {
        Issue issue = issue(IssueState.RECEIVED, 1, false);
        ReportId report = new ReportId(UUID.randomUUID());
        List<NotificationRequested> requests = IssueNotifications.forIssueEvent(
                new ReportSubmitted(report, issue.id(), IssueTest.AREA, BUILDING, 1, NOW), SOURCE, issue, REPORTER,
                "Garage level -1", audience(issue), NOW);

        assertThat(requests).satisfiesExactly(receipt -> {
            assertThat(receipt.templateKey()).isEqualTo("report.received");
            assertThat(receipt.recipients()).containsExactly(REPORTER);
            assertThat(receipt.params()).containsExactly(entry("reportId", report.toString()));
            assertThat(receipt.priority()).isEqualTo("normal");
            assertThat(receipt.sourceEventId()).isEqualTo(SOURCE);
            assertThat(receipt.issueId()).isEqualTo(issue.id());
            assertThat(receipt.buildingId()).isEqualTo(BUILDING);
            assertThat(receipt.aggregateVersion()).isEqualTo(1);
            assertThat(receipt.type()).isEqualTo("NotificationRequested");
        }, reported -> {
            // Active administrators of the building only: not the residents, nor anyone of another building.
            assertThat(reported.templateKey()).isEqualTo("issue.reported");
            assertThat(reported.recipients()).containsExactly(ADMIN, OTHER_ADMIN);
            assertThat(reported.params()).containsOnly(entry("issueId", issue.id().toString()),
                    entry("areaLabel", "Garage level -1"));
            assertThat(reported.priority()).isEqualTo("normal");
            assertThat(reported.sourceEventId()).isEqualTo(SOURCE);
        });
        assertThat(requests).extracting(NotificationRequested::notificationId).doesNotHaveDuplicates();
    }

    @Test
    void anAdministratorWhoReportsOnBehalfOfAResidentIsNotToldAboutTheirOwnReport() {
        Issue issue = issue(IssueState.RECEIVED, 1, false);
        List<NotificationRequested> requests = IssueNotifications.forIssueEvent(
                new ReportSubmitted(new ReportId(UUID.randomUUID()), issue.id(), IssueTest.AREA, BUILDING, 1, NOW),
                SOURCE, issue, ADMIN, null, audience(issue), NOW);

        assertThat(requests).extracting(NotificationRequested::templateKey)
                .containsExactly("report.received", "issue.reported");
        assertThat(requests.get(1).recipients()).containsExactly(OTHER_ADMIN);
        assertThat(requests.get(1).params()).as("no area label to show")
                .containsExactly(entry("issueId", issue.id().toString()));
    }

    @Test
    void aReportInABuildingWithNoOtherAdministratorAnnouncesItToNobody() {
        memberships.removeIf(m -> m.userId().equals(OTHER_ADMIN));
        Issue issue = issue(IssueState.RECEIVED, 1, false);
        List<NotificationRequested> requests = IssueNotifications.forIssueEvent(
                new ReportSubmitted(new ReportId(UUID.randomUUID()), issue.id(), IssueTest.AREA, BUILDING, 1, NOW),
                SOURCE, issue, ADMIN, "Garage level -1", audience(issue), NOW);

        assertThat(requests).extracting(NotificationRequested::templateKey).containsExactly("report.received");
    }

    @Test
    void aTriageDecisionGoesToTheFollowersButNotToTheAdministratorWhoMadeIt() {
        Issue issue = issue(IssueState.TRIAGED, 2, false);
        List<NotificationRequested> requests = IssueNotifications.forIssueEvent(
                new IssueTriaged(issue.id(), BUILDING, 2, IssueCategory.PLUMBING, IssueUrgency.HIGH, NOW), SOURCE,
                issue, OTHER_ADMIN, "Garage level -1", audience(issue), NOW);

        assertThat(requests).singleElement().satisfies(request -> {
            assertThat(request.templateKey()).isEqualTo("issue.triaged");
            assertThat(request.recipients()).containsExactly(REPORTER);
            assertThat(request.params()).containsOnly(entry("issueId", issue.id().toString()),
                    entry("category", "plumbing"), entry("urgency", "high"));
        });
    }

    @Test
    void aPublishedSummaryGoesToTheBuildingsResidentsAndFollowers() {
        Issue issue = issue(IssueState.TRIAGED, 3, true);
        List<NotificationRequested> requests = IssueNotifications.forIssueEvent(
                new IssueSummaryPublished(issue.id(), BUILDING, 3, issue.publishedSummaryId().orElseThrow(), NOW),
                SOURCE, issue, ADMIN, "Garage level -1", audience(issue), NOW);

        assertThat(requests).singleElement().satisfies(request -> {
            assertThat(request.templateKey()).isEqualTo("issue.summary_published");
            assertThat(request.recipients())
                    .containsExactly(OTHER_ADMIN, REPORTER, NEIGHBOUR, SUBSCRIBED_NEIGHBOUR);
            // The summary itself is read through the API, under authorisation: only its place travels.
            assertThat(request.params()).containsOnly(entry("issueId", issue.id().toString()),
                    entry("areaLabel", "Garage level -1"));
        });
    }

    @ParameterizedTest
    @ValueSource(strings = {"multi\nline", ""})
    void anAreaLabelNotificationCannotShowIsLeftOut(String label) {
        Issue issue = issue(IssueState.TRIAGED, 3, true);
        List<NotificationRequested> requests = IssueNotifications.forIssueEvent(
                new IssueSummaryPublished(issue.id(), BUILDING, 3, issue.publishedSummaryId().orElseThrow(), NOW),
                SOURCE, issue, ADMIN, label, audience(issue), NOW);
        assertThat(requests.getFirst().params()).containsOnlyKeys("issueId");
    }

    @Test
    void anAreaLabelOfUpTo120CodePointsIsKept() {
        Issue issue = issue(IssueState.TRIAGED, 3, true);
        String longest = "é".repeat(120);
        IssueSummaryPublished event =
                new IssueSummaryPublished(issue.id(), BUILDING, 3, issue.publishedSummaryId().orElseThrow(), NOW);
        assertThat(IssueNotifications.forIssueEvent(event, SOURCE, issue, ADMIN, longest, audience(issue), NOW)
                .getFirst().params()).containsEntry("areaLabel", longest);
        assertThat(IssueNotifications.forIssueEvent(event, SOURCE, issue, ADMIN, longest + "é", audience(issue), NOW)
                .getFirst().params()).doesNotContainKey("areaLabel");
    }

    @Test
    void eventsForOtherServicesNotifyNobody() {
        Issue issue = issue(IssueState.TRIAGED, 2, false);
        assertThat(IssueNotifications.forIssueEvent(IssueStateChanged.of(issue, "Garage level -1"), SOURCE, issue,
                ADMIN, "Garage level -1", audience(issue), NOW)).isEmpty();
    }

    @Test
    void nobodyLeftAfterTheActorMeansNoRequest() {
        Issue issue = issue(IssueState.TRIAGED, 2, false);
        List<NotificationRequested> requests = IssueNotifications.forIssueEvent(
                new IssueTriaged(issue.id(), BUILDING, 2, IssueCategory.PLUMBING, IssueUrgency.HIGH, NOW), SOURCE,
                issue, REPORTER, "Garage level -1",
                () -> Audience.of(issue, memberships, List.of(REPORTER), List.of(), NOW), NOW);
        assertThat(requests).isEmpty();
    }

    // --- Dispatch events ---

    static DispatchEvent event(DispatchEventType type, InterventionState state, Optional<String> code) {
        return DispatchEventIntakeTest.event(type, INTERVENTION, 3, state, code, false, Optional.empty());
    }

    static DispatchEventRecord applied(DispatchEvent event) {
        return new DispatchEventRecord(event, DispatchEventRecord.Outcome.APPLIED, Optional.empty(), Optional.of(4),
                NOW);
    }

    static DispatchEventRecord historyOnly(DispatchEvent event, String reason) {
        return new DispatchEventRecord(event, DispatchEventRecord.Outcome.HISTORY_ONLY, Optional.of(reason),
                Optional.of(4), NOW);
    }

    List<NotificationRequested> dispatch(DispatchEventRecord record, Optional<InterventionState> previous) {
        Issue issue = issue(IssueState.SCHEDULED, 5, true);
        return IssueNotifications.forDispatchEvent(record, previous, issue, audience(issue), NOW);
    }

    @ParameterizedTest
    @ValueSource(strings = {"accept", "counterpropose"})
    void aContractorsAnswerGoesToTheAdministrators(String decision) {
        DispatchEvent event = event(DispatchEventType.CONTRACTOR_RESPONDED, InterventionState.SCHEDULING_PENDING,
                Optional.of(decision));
        assertThat(dispatch(applied(event), Optional.of(InterventionState.SENT))).singleElement()
                .satisfies(request -> {
                    assertThat(request.templateKey()).isEqualTo("intervention.contractor_responded");
                    assertThat(request.recipients()).containsExactly(ADMIN, OTHER_ADMIN);
                    assertThat(request.params()).containsOnly(entry("issueId", IssueTest.ID.toString()),
                            entry("interventionId", INTERVENTION.toString()), entry("response", decision));
                    assertThat(request.sourceEventId()).isEqualTo(event.eventId());
                });
    }

    @Test
    void aDeclineIsAContractorsAnswerTooWithoutItsReason() {
        DispatchEvent event = event(DispatchEventType.INTERVENTION_DECLINED, InterventionState.DECLINED,
                Optional.of("unavailable"));
        assertThat(dispatch(applied(event), Optional.of(InterventionState.SENT))).singleElement()
                .satisfies(request -> {
                    assertThat(request.templateKey()).isEqualTo("intervention.contractor_responded");
                    assertThat(request.recipients()).containsExactly(ADMIN, OTHER_ADMIN);
                    assertThat(request.params()).containsEntry("response", "decline")
                            .doesNotContainValue("unavailable");
                });
    }

    @Test
    void aBookedVisitGoesToTheAdministratorsAndFollowersWithItsWindow() {
        DispatchEvent event = event(DispatchEventType.BOOKING_CONFIRMED, InterventionState.BOOKED, Optional.empty());
        assertThat(dispatch(applied(event), Optional.of(InterventionState.SCHEDULING_PENDING))).singleElement()
                .satisfies(request -> {
                    assertThat(request.templateKey()).isEqualTo("booking.confirmed");
                    assertThat(request.recipients())
                            .containsExactly(ADMIN, OTHER_ADMIN, REPORTER, SUBSCRIBED_NEIGHBOUR);
                    assertThat(request.params()).containsOnly(entry("issueId", IssueTest.ID.toString()),
                            entry("interventionId", INTERVENTION.toString()),
                            entry("windowStart", "2026-12-02T09:00:00Z"), entry("windowEnd", "2026-12-02T12:00:00Z"));
                });
    }

    @ParameterizedTest
    @ValueSource(strings = {"rejected", "failed", "discrepancy"})
    void aBookingTheCalendarDidNotRecordIsUrgentForTheAdministratorsOnly(String state) {
        DispatchEvent event = event(DispatchEventType.BOOKING_STATE_CHANGED, InterventionState.SCHEDULING_PENDING,
                Optional.of(state));
        assertThat(dispatch(historyOnly(event, DispatchEventRecord.BOOKING_ONLY),
                Optional.of(InterventionState.SCHEDULING_PENDING))).singleElement().satisfies(request -> {
                    assertThat(request.templateKey()).isEqualTo("booking.not_recorded");
                    assertThat(request.recipients()).containsExactly(ADMIN, OTHER_ADMIN);
                    assertThat(request.priority()).isEqualTo("high");
                    assertThat(request.params()).containsOnlyKeys("issueId", "interventionId");
                });
    }

    @ParameterizedTest
    @ValueSource(strings = {"requested", "uncertain", "cancelled"})
    void aBookingStillOnItsWayOrCancelledByItsOwnStateTellsNobody(String state) {
        DispatchEvent event = event(DispatchEventType.BOOKING_STATE_CHANGED, InterventionState.SCHEDULING_PENDING,
                Optional.of(state));
        assertThat(dispatch(historyOnly(event, DispatchEventRecord.BOOKING_ONLY),
                Optional.of(InterventionState.SCHEDULING_PENDING))).isEmpty();
    }

    @ParameterizedTest
    @EnumSource(value = DispatchEventType.class, names = {"INTERVENTION_CANCELLATION_PENDING", "INTERVENTION_CANCELLED"})
    void cancellingABookedVisitIsToldOnceWhicheverCancellationEventComesFirst(DispatchEventType type) {
        InterventionState state = type == DispatchEventType.INTERVENTION_CANCELLED
                ? InterventionState.CANCELLED
                : InterventionState.CANCELLATION_PENDING;
        DispatchEvent event = event(type, state, Optional.of("administrator_cancelled"));

        assertThat(dispatch(applied(event), Optional.of(InterventionState.BOOKED))).singleElement()
                .satisfies(request -> {
                    assertThat(request.templateKey()).isEqualTo("booking.cancelled");
                    assertThat(request.recipients())
                            .containsExactly(ADMIN, OTHER_ADMIN, REPORTER, SUBSCRIBED_NEIGHBOUR);
                });
        // The second one finds the intervention no longer booked.
        assertThat(dispatch(applied(event), Optional.of(InterventionState.CANCELLATION_PENDING))).isEmpty();
        // Cancelled before anything was booked: no visit to cancel.
        assertThat(dispatch(applied(event), Optional.of(InterventionState.SENT))).isEmpty();
        assertThat(dispatch(applied(event), Optional.empty())).isEmpty();
    }

    @ParameterizedTest
    @ValueSource(strings = {"issue_resolved", "issue_cancelled"})
    void aCancellationThatFollowsTheIssuesClosureTellsNobody(String code) {
        DispatchEvent event = event(DispatchEventType.INTERVENTION_CANCELLED, InterventionState.CANCELLED,
                Optional.of(code));
        assertThat(dispatch(applied(event), Optional.of(InterventionState.BOOKED))).isEmpty();
    }

    @Test
    void reportedCompletionGoesToTheAdministratorsAndFollowers() {
        DispatchEvent event = event(DispatchEventType.COMPLETION_REPORTED, InterventionState.COMPLETION_REPORTED,
                Optional.empty());
        assertThat(dispatch(applied(event), Optional.of(InterventionState.IN_PROGRESS))).singleElement()
                .satisfies(request -> {
                    assertThat(request.templateKey()).isEqualTo("intervention.completed");
                    assertThat(request.recipients())
                            .containsExactly(ADMIN, OTHER_ADMIN, REPORTER, SUBSCRIBED_NEIGHBOUR);
                    assertThat(request.params()).containsOnlyKeys("issueId", "interventionId");
                });
    }

    @ParameterizedTest
    @EnumSource(value = DispatchEventType.class,
            names = {"INTERVENTION_APPROVED", "INTERVENTION_TERMS_CHANGED", "INTERVENTION_STARTED", "REWORK_REQUESTED"})
    void eventsForTheContractorOrWithNoTemplateAreNotIssues(DispatchEventType type) {
        DispatchEvent event = event(type, InterventionState.SENT, Optional.empty());
        assertThat(dispatch(applied(event), Optional.of(InterventionState.AWAITING_APPROVAL))).isEmpty();
    }

    @ParameterizedTest
    @ValueSource(strings = {DispatchEventRecord.STALE_VERSION, DispatchEventRecord.ENDED_INTERVENTION,
            DispatchEventRecord.ISSUE_CLOSED})
    void anEventShownInHistoryOnlyBecauseItWasLateOrOutOfPlaceTellsNobody(String reason) {
        DispatchEvent event = event(DispatchEventType.COMPLETION_REPORTED, InterventionState.COMPLETION_REPORTED,
                Optional.empty());
        assertThat(dispatch(historyOnly(event, reason), Optional.of(InterventionState.IN_PROGRESS))).isEmpty();
    }

    @Test
    void aFailedEventTellsNobody() {
        DispatchEvent event = event(DispatchEventType.COMPLETION_REPORTED, InterventionState.COMPLETION_REPORTED,
                Optional.empty());
        DispatchEventRecord failed = new DispatchEventRecord(event, DispatchEventRecord.Outcome.FAILED,
                Optional.of(DispatchEventRecord.BUILDING_MISMATCH), Optional.empty(), NOW);
        assertThat(dispatch(failed, Optional.of(InterventionState.IN_PROGRESS))).isEmpty();
    }

    // --- Requests ---

    @Test
    void theSameEventAlwaysGivesTheSameNotificationId() {
        DispatchEvent event = event(DispatchEventType.COMPLETION_REPORTED, InterventionState.COMPLETION_REPORTED,
                Optional.empty());
        UUID first = dispatch(applied(event), Optional.empty()).getFirst().notificationId();
        assertThat(dispatch(applied(event), Optional.empty()).getFirst().notificationId()).isEqualTo(first);
        assertThat(first).isEqualTo(NotificationRequested.notificationIdOf(event.eventId(), "intervention.completed",
                0));
        assertThat(NotificationRequested.notificationIdOf(event.eventId(), "booking.confirmed", 0)).isNotEqualTo(first);
    }

    @Test
    void moreThan500RecipientsAreSplitIntoRequestsWithTheirOwnIds() {
        IntStream.rangeClosed(1, 1001).forEach(i -> memberships.add(membership(new UserId("resident-%04d".formatted(i)),
                BUILDING, MembershipRole.RESIDENT, MembershipStatus.ACTIVE)));
        Issue issue = issue(IssueState.TRIAGED, 3, true);
        List<NotificationRequested> requests = IssueNotifications.forIssueEvent(
                new IssueSummaryPublished(issue.id(), BUILDING, 3, issue.publishedSummaryId().orElseThrow(), NOW),
                SOURCE, issue, ADMIN, "Garage level -1", audience(issue), NOW);

        // 1,001 new residents, the 3 already there and the other administrator; the publisher is left out.
        assertThat(requests).extracting(r -> r.recipients().size()).containsExactly(500, 500, 5);
        assertThat(requests).extracting(NotificationRequested::notificationId).doesNotHaveDuplicates();
        assertThat(requests.stream().flatMap(r -> r.recipients().stream())).hasSize(1005).doesNotHaveDuplicates();
    }

    @Test
    void aRequestNeedsOneTo500DistinctRecipients() {
        Issue issue = issue(IssueState.TRIAGED, 2, false);
        assertThatThrownBy(() -> new NotificationRequested(UUID.randomUUID(), SOURCE, issue.id(), BUILDING, 2,
                List.of(), "issue.triaged", Map.of(), "normal", NOW))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new NotificationRequested(UUID.randomUUID(), SOURCE, issue.id(), BUILDING, 2,
                List.of(ADMIN, ADMIN), "issue.triaged", Map.of(), "normal", NOW))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void noParamHoldsTextAPersonWrote() {
        Issue issue = issue(IssueState.TRIAGED, 3, true);
        List<NotificationRequested> all = new ArrayList<>();
        all.addAll(IssueNotifications.forIssueEvent(
                new IssueTriaged(issue.id(), BUILDING, 2, IssueCategory.PLUMBING, IssueUrgency.HIGH, NOW), SOURCE,
                issue, ADMIN, "Garage level -1", audience(issue), NOW));
        all.addAll(IssueNotifications.forIssueEvent(
                new IssueSummaryPublished(issue.id(), BUILDING, 3, issue.publishedSummaryId().orElseThrow(), NOW),
                SOURCE, issue, ADMIN, "Garage level -1", audience(issue), NOW));
        for (DispatchEventType type : DispatchEventType.values()) {
            all.addAll(dispatch(applied(event(type, InterventionState.BOOKED, Optional.of("accept"))),
                    Optional.of(InterventionState.BOOKED)));
        }
        // Only the template catalogue's parameter names, holding IDs, codes, the area label and times.
        assertThat(all).flatExtracting(r -> r.params().keySet()).isSubsetOf("issueId", "interventionId", "category",
                "urgency", "areaLabel", "response", "windowStart", "windowEnd", "reportId");
    }
}
