package pt.isep.bmc.issue.config;

import java.time.Clock;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import pt.isep.bmc.issue.adapters.in.startup.PendingCriticalChecksRunner;
import pt.isep.bmc.issue.application.command.ApplyDispatchEventService;
import pt.isep.bmc.issue.application.command.CloseIssueService;
import pt.isep.bmc.issue.application.command.CompletePendingCriticalChecksService;
import pt.isep.bmc.issue.application.command.DecideTriageService;
import pt.isep.bmc.issue.application.command.ImpactService;
import pt.isep.bmc.issue.application.command.LinkIssuesService;
import pt.isep.bmc.issue.application.command.MembershipAnnouncementService;
import pt.isep.bmc.issue.application.command.NotificationRequests;
import pt.isep.bmc.issue.application.command.PublishSummaryService;
import pt.isep.bmc.issue.application.command.PurgeExpiredIdempotencyKeysService;
import pt.isep.bmc.issue.application.command.RecordTriageSuggestionService;
import pt.isep.bmc.issue.application.command.SubmitReportService;
import pt.isep.bmc.issue.application.command.SubscriptionService;
import pt.isep.bmc.issue.application.port.in.CompletePendingCriticalChecksUseCase;
import pt.isep.bmc.issue.application.port.out.AssociationRepository;
import pt.isep.bmc.issue.application.port.out.BuildingKpiReadModel;
import pt.isep.bmc.issue.application.port.out.BuildingRepository;
import pt.isep.bmc.issue.application.port.out.ClosureDecisionRepository;
import pt.isep.bmc.issue.application.port.out.CriticalCheckLog;
import pt.isep.bmc.issue.application.port.out.CriticalSignalRepository;
import pt.isep.bmc.issue.application.port.out.DispatchEventLog;
import pt.isep.bmc.issue.application.port.out.DuplicateReadModel;
import pt.isep.bmc.issue.application.port.out.EventOutbox;
import pt.isep.bmc.issue.application.port.out.IdGenerator;
import pt.isep.bmc.issue.application.port.out.IdempotencyStore;
import pt.isep.bmc.issue.application.port.out.ImpactRepository;
import pt.isep.bmc.issue.application.port.out.InterventionRepository;
import pt.isep.bmc.issue.application.port.out.IssueReadModel;
import pt.isep.bmc.issue.application.port.out.IssueRepository;
import pt.isep.bmc.issue.application.port.out.MembershipRepository;
import pt.isep.bmc.issue.application.port.out.ProfileReadModel;
import pt.isep.bmc.issue.application.port.out.ReportReadModel;
import pt.isep.bmc.issue.application.port.out.ReportRepository;
import pt.isep.bmc.issue.application.port.out.SubscriptionRepository;
import pt.isep.bmc.issue.application.port.out.SummaryRepository;
import pt.isep.bmc.issue.application.port.out.TransactionRunner;
import pt.isep.bmc.issue.application.port.out.TriageDecisionRepository;
import pt.isep.bmc.issue.application.port.out.TriageSuggestionRepository;
import pt.isep.bmc.issue.application.query.BuildingAreasQueryService;
import pt.isep.bmc.issue.application.query.BuildingKpisQueryService;
import pt.isep.bmc.issue.application.query.DuplicateQueryService;
import pt.isep.bmc.issue.application.query.IssueQueryService;
import pt.isep.bmc.issue.application.query.ProfileQueryService;
import pt.isep.bmc.issue.application.query.ReportQueryService;
import pt.isep.bmc.issue.domain.issue.CriticalAlertsV1;
import pt.isep.bmc.issue.domain.issue.CriticalRules;

/** Registers the use cases, built from their ports. */
@Configuration(proxyBeanMethods = false)
class UseCaseConfig {

    @Bean
    Clock clock() {
        return Clock.systemUTC();
    }

    /** Issue's own critical rule set (technical design 5, step 1). One bean, so a test can replace it. */
    @Bean
    CriticalRules criticalRules() {
        return new CriticalAlertsV1();
    }

    @Bean
    SubmitReportService submitReportService(
            TransactionRunner transactions,
            MembershipRepository memberships,
            BuildingRepository buildings,
            IssueRepository issues,
            ReportRepository reports,
            CriticalSignalRepository criticalSignals,
            CriticalRules criticalRules,
            CriticalCheckLog criticalCheckLog,
            EventOutbox outbox,
            IdempotencyStore idempotency,
            IdGenerator ids,
            NotificationRequests notifications,
            Clock clock) {
        return new SubmitReportService(
                transactions, memberships, buildings, issues, reports, criticalSignals, criticalRules,
                criticalCheckLog, outbox, idempotency, ids, notifications, clock);
    }

    /** US-10-03: the {@code NotificationRequested} rows an event leads to, in the same transaction. */
    @Bean
    NotificationRequests notificationRequests(
            MembershipRepository memberships,
            ReportRepository reports,
            SubscriptionRepository subscriptions,
            EventOutbox outbox,
            IdGenerator ids) {
        return new NotificationRequests(memberships, reports, subscriptions, outbox, ids);
    }

    @Bean
    CompletePendingCriticalChecksService completePendingCriticalChecksService(
            TransactionRunner transactions,
            IssueRepository issues,
            ReportRepository reports,
            CriticalSignalRepository criticalSignals,
            CriticalRules criticalRules,
            CriticalCheckLog criticalCheckLog,
            Clock clock) {
        return new CompletePendingCriticalChecksService(
                transactions, issues, reports, criticalSignals, criticalRules, criticalCheckLog, clock,
                CompletePendingCriticalChecksService.DEFAULT_BATCH_SIZE);
    }

    /** At every start, in the background: complete the critical checks that are still pending. */
    @Bean
    @ConditionalOnProperty(name = "bmc.critical-check.pending-at-start", havingValue = "true", matchIfMissing = true)
    PendingCriticalChecksRunner pendingCriticalChecksRunner(CompletePendingCriticalChecksUseCase checks) {
        return new PendingCriticalChecksRunner(checks);
    }

    @Bean
    PurgeExpiredIdempotencyKeysService purgeExpiredIdempotencyKeysService(
            TransactionRunner transactions, IdempotencyStore idempotency, Clock clock) {
        return new PurgeExpiredIdempotencyKeysService(
                transactions, idempotency, clock, PurgeExpiredIdempotencyKeysService.DEFAULT_BATCH_SIZE);
    }

    @Bean
    DecideTriageService decideTriageService(
            TransactionRunner transactions,
            MembershipRepository memberships,
            BuildingRepository buildings,
            IssueRepository issues,
            ReportRepository reports,
            TriageDecisionRepository decisions,
            EventOutbox outbox,
            IdempotencyStore idempotency,
            IdGenerator ids,
            NotificationRequests notifications,
            Clock clock) {
        return new DecideTriageService(transactions, memberships, buildings, issues, reports, decisions, outbox,
                idempotency, ids, notifications, clock);
    }

    /** US-09-02: resolving, cancelling and reopening an issue. */
    @Bean
    CloseIssueService closeIssueService(
            TransactionRunner transactions,
            MembershipRepository memberships,
            BuildingRepository buildings,
            IssueRepository issues,
            ReportRepository reports,
            InterventionRepository interventions,
            ClosureDecisionRepository decisions,
            EventOutbox outbox,
            IdempotencyStore idempotency,
            IdGenerator ids,
            NotificationRequests notifications,
            Clock clock) {
        return new CloseIssueService(transactions, memberships, buildings, issues, reports, interventions, decisions,
                outbox, idempotency, ids, notifications, clock);
    }

    /** US-05: confirming, rejecting and undoing that two issues are the same fault. */
    @Bean
    LinkIssuesService linkIssuesService(
            TransactionRunner transactions,
            MembershipRepository memberships,
            IssueRepository issues,
            ReportRepository reports,
            AssociationRepository associations,
            IdempotencyStore idempotency,
            Clock clock) {
        return new LinkIssuesService(transactions, memberships, issues, reports, associations, idempotency, clock);
    }

    /** US-05: the possible duplicates of an issue. */
    @Bean
    DuplicateQueryService duplicateQueryService(
            TransactionRunner transactions,
            IssueRepository issues,
            MembershipRepository memberships,
            ReportRepository reports,
            DuplicateReadModel readModel,
            Clock clock) {
        return new DuplicateQueryService(transactions, issues, memberships, reports, readModel, clock);
    }

    /** US-07-03: Dispatch's events from {@code issue.inbox}; the listener of EN-02-02 (#78) calls it. */
    @Bean
    ApplyDispatchEventService applyDispatchEventService(
            TransactionRunner transactions,
            BuildingRepository buildings,
            IssueRepository issues,
            InterventionRepository interventions,
            DispatchEventLog dispatchEvents,
            EventOutbox outbox,
            IdGenerator ids,
            NotificationRequests notifications,
            Clock clock) {
        return new ApplyDispatchEventService(transactions, buildings, issues, interventions, dispatchEvents, outbox,
                ids, notifications, clock);
    }

    @Bean
    RecordTriageSuggestionService recordTriageSuggestionService(
            TransactionRunner transactions,
            BuildingRepository buildings,
            IssueRepository issues,
            TriageSuggestionRepository suggestions,
            EventOutbox outbox,
            IdGenerator ids,
            Clock clock) {
        return new RecordTriageSuggestionService(transactions, buildings, issues, suggestions, outbox, ids, clock);
    }

    @Bean
    PublishSummaryService publishSummaryService(
            TransactionRunner transactions,
            MembershipRepository memberships,
            BuildingRepository buildings,
            IssueRepository issues,
            ReportRepository reports,
            SummaryRepository summaries,
            EventOutbox outbox,
            IdempotencyStore idempotency,
            IdGenerator ids,
            NotificationRequests notifications,
            Clock clock) {
        return new PublishSummaryService(transactions, memberships, buildings, issues, reports, summaries, outbox,
                idempotency, ids, notifications, clock);
    }

    @Bean
    ImpactService impactService(
            TransactionRunner transactions,
            MembershipRepository memberships,
            IssueRepository issues,
            ReportRepository reports,
            ImpactRepository impacts,
            Clock clock) {
        return new ImpactService(transactions, memberships, issues, reports, impacts, clock);
    }

    @Bean
    SubscriptionService subscriptionService(
            TransactionRunner transactions,
            MembershipRepository memberships,
            IssueRepository issues,
            ReportRepository reports,
            SubscriptionRepository subscriptions,
            Clock clock) {
        return new SubscriptionService(transactions, memberships, issues, reports, subscriptions, clock);
    }

    @Bean
    IssueQueryService issueQueryService(
            TransactionRunner transactions,
            IssueReadModel readModel,
            MembershipRepository memberships,
            ReportRepository reports,
            Clock clock) {
        return new IssueQueryService(transactions, readModel, memberships, reports, clock);
    }

    @Bean
    MembershipAnnouncementService membershipAnnouncementService(
            TransactionRunner transactions, MembershipRepository memberships, EventOutbox outbox, Clock clock) {
        return new MembershipAnnouncementService(transactions, memberships, outbox, clock);
    }

    @Bean
    ReportQueryService reportQueryService(
            TransactionRunner transactions, ReportReadModel readModel, MembershipRepository memberships, Clock clock) {
        return new ReportQueryService(transactions, readModel, memberships, clock);
    }

    @Bean
    ProfileQueryService profileQueryService(TransactionRunner transactions, ProfileReadModel readModel, Clock clock) {
        return new ProfileQueryService(transactions, readModel, clock);
    }

    @Bean
    BuildingAreasQueryService buildingAreasQueryService(
            TransactionRunner transactions, BuildingRepository buildings, MembershipRepository memberships, Clock clock) {
        return new BuildingAreasQueryService(transactions, buildings, memberships, clock);
    }

    @Bean
    BuildingKpisQueryService buildingKpisQueryService(
            TransactionRunner transactions,
            MembershipRepository memberships,
            BuildingRepository buildings,
            BuildingKpiReadModel readModel,
            Clock clock) {
        return new BuildingKpisQueryService(transactions, memberships, buildings, readModel, clock);
    }
}
