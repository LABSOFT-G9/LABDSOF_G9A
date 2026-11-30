package pt.isep.bmc.issue.application.command;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import pt.isep.bmc.issue.application.error.NotFoundException;
import pt.isep.bmc.issue.application.idempotency.IdempotentExecutor;
import pt.isep.bmc.issue.application.port.in.CloseIssueUseCase;
import pt.isep.bmc.issue.application.port.out.BuildingRepository;
import pt.isep.bmc.issue.application.port.out.ClosureDecisionRepository;
import pt.isep.bmc.issue.application.port.out.EventOutbox;
import pt.isep.bmc.issue.application.port.out.IdGenerator;
import pt.isep.bmc.issue.application.port.out.IdempotencyRecord;
import pt.isep.bmc.issue.application.port.out.IdempotencyScope;
import pt.isep.bmc.issue.application.port.out.IdempotencyStore;
import pt.isep.bmc.issue.application.port.out.InterventionRepository;
import pt.isep.bmc.issue.application.port.out.IssueRepository;
import pt.isep.bmc.issue.application.port.out.MembershipRepository;
import pt.isep.bmc.issue.application.port.out.OutboxEvent;
import pt.isep.bmc.issue.application.port.out.ReportRepository;
import pt.isep.bmc.issue.application.port.out.TransactionRunner;
import pt.isep.bmc.issue.domain.building.Area;
import pt.isep.bmc.issue.domain.dispatch.InterventionProjection;
import pt.isep.bmc.issue.domain.event.DomainEvent;
import pt.isep.bmc.issue.domain.issue.ClosureDecision;
import pt.isep.bmc.issue.domain.issue.Issue;
import pt.isep.bmc.issue.domain.issue.IssueClosing;
import pt.isep.bmc.issue.domain.issue.IssueClosing.ClosingOutcome;
import pt.isep.bmc.issue.domain.issue.IssueId;
import pt.isep.bmc.issue.domain.issue.IssueTriage;
import pt.isep.bmc.issue.domain.membership.BuildingAccess;

/**
 * Stores a closure decision (resolution, cancellation or reopening), the
 * issue's next version, the history entry, Issue's copy of an intervention that
 * ends with the issue, the outbox rows (with the {@code NotificationRequested}
 * rows for the issue's followers, US-10-03) and the idempotency record in
 * <b>one</b> transaction (US-09-02; technical design 3.1 and 5). A rejected
 * decision stores nothing.
 *
 * <p>Concurrency as in {@link DecideTriageService}: the idempotency key is the
 * first write, then the issue row is locked, so of two administrators who act
 * from the same version the second gets {@code VERSION_CONFLICT}, and a
 * Dispatch event applied in between moves the version too. Dispatch's events
 * take the same issue lock ({@link ApplyDispatchEventService}).
 */
public final class CloseIssueService implements CloseIssueUseCase {

    public static final String OPERATION_CLOSURE = "POST /issues/{id}/closure";
    public static final String OPERATION_CANCELLATION = "POST /issues/{id}/cancellation";
    public static final String OPERATION_REOPENING = "POST /issues/{id}/reopening";
    static final Duration KEY_RETENTION = Duration.ofHours(24);
    private static final int OK = 200;

    private final MembershipRepository memberships;
    private final BuildingRepository buildings;
    private final IssueRepository issues;
    private final ReportRepository reports;
    private final InterventionRepository interventions;
    private final ClosureDecisionRepository decisions;
    private final EventOutbox outbox;
    private final IdempotencyStore idempotency;
    private final IdempotentExecutor idempotent;
    private final IdGenerator ids;
    private final NotificationRequests notifications;
    private final Clock clock;

    public CloseIssueService(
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
        this.memberships = memberships;
        this.buildings = buildings;
        this.issues = issues;
        this.reports = reports;
        this.interventions = interventions;
        this.decisions = decisions;
        this.outbox = outbox;
        this.idempotency = idempotency;
        this.idempotent = new IdempotentExecutor(transactions, idempotency);
        this.ids = ids;
        this.notifications = notifications;
        this.clock = clock;
    }

    @Override
    public ClosureReceipt decide(CloseIssueCommand command) {
        IdempotencyScope scope = new IdempotencyScope(command.actor(), operation(command), command.idempotencyKey());
        String requestHash = IdempotentExecutor.fingerprint(command.issueId(), command.expectedVersion(),
                command.kind(), command.reasonCode(), command.reason());
        // Millisecond precision, so the stored and the returned times are the same.
        Instant now = clock.instant().truncatedTo(ChronoUnit.MILLIS);
        return idempotent.execute(scope, requestHash, now, () -> apply(command, scope, requestHash, now),
                record -> replay(command, record, now));
    }

    static String operation(CloseIssueCommand command) {
        return switch (command.action()) {
            case RESOLVED -> OPERATION_CLOSURE;
            case CANCELLED -> OPERATION_CANCELLATION;
            case REOPENED -> OPERATION_REOPENING;
        };
    }

    private ClosureReceipt apply(CloseIssueCommand command, IdempotencyScope scope, String requestHash, Instant now) {
        // First write, before the issue is even read: a retry with the same key waits
        // here. A decision is only stored from the expected version, so its resulting
        // version is known already. Any rejection below rolls this row back.
        idempotency.record(new IdempotencyRecord(scope, requestHash, OK, command.issueId().value(),
                command.expectedVersion() + 1, now, now.plus(KEY_RETENTION)));

        Issue issue = issues.findForUpdate(command.issueId()).orElseThrow(NotFoundException::new);
        BuildingAccess access = BuildingAccess.of(command.actor(), memberships.findByUser(command.actor()), now);
        boolean callerReported = reports.existsByIssueAndAuthor(issue.id(), command.actor());
        String areaLabel = buildings.findArea(issue.areaId()).map(Area::label)
                .orElseThrow(() -> new IllegalStateException("issue points at a missing area"));
        List<InterventionProjection> known = interventions.forIssue(issue.id());
        int sequence = issues.nextHistorySequence(issue.id());

        ClosingOutcome outcome = switch (command.action()) {
            case RESOLVED -> IssueClosing.resolve(access, issue, callerReported, command.expectedVersion(),
                    command.kind(), command.reason(), known, sequence, areaLabel, now);
            case CANCELLED -> IssueClosing.cancel(access, issue, callerReported, command.expectedVersion(),
                    command.reason(), known, sequence, areaLabel, now);
            case REOPENED -> IssueClosing.reopen(access, issue, callerReported, command.expectedVersion(),
                    command.reasonCode(), command.reason(), known, sequence, areaLabel, now);
        };

        issues.update(outcome.issue());
        decisions.add(outcome.decision());
        issues.appendHistory(outcome.history());
        outcome.endedIntervention().ifPresent(interventions::save);
        for (DomainEvent event : outcome.events()) {
            OutboxEvent written = new OutboxEvent(ids.newId(), event, command.correlationId());
            outbox.append(written);
            notifications.afterIssueEvent(written, outcome.issue(), command.actor(), areaLabel, now);
        }
        return receipt(outcome.decision(), false);
    }

    /**
     * The stored receipt, for a caller who may still act on this issue. The key
     * proves who asked first, not what that user may do now: a revoked
     * administrator gets the same refusal as for a new decision.
     */
    private ClosureReceipt replay(CloseIssueCommand command, IdempotencyRecord record, Instant now) {
        IssueId issueId = new IssueId(record.resourceId());
        Issue issue = issues.find(issueId)
                .orElseThrow(() -> new IllegalStateException("idempotency record points at a missing issue"));
        IssueTriage.authorise(
                BuildingAccess.of(command.actor(), memberships.findByUser(command.actor()), now),
                issue,
                reports.existsByIssueAndAuthor(issueId, command.actor()));
        ClosureDecision decision = decisions.find(issueId, record.resourceVersion())
                .orElseThrow(() -> new IllegalStateException("idempotency record points at a missing decision"));
        return receipt(decision, true);
    }

    /** A decision's receipt always describes the decision: its state, at its own version. */
    private static ClosureReceipt receipt(ClosureDecision decision, boolean replayed) {
        return new ClosureReceipt(decision.issueId(), decision.resultingState(), decision.resultingVersion(),
                decision, replayed);
    }
}
