package pt.isep.bmc.issue.application.command;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Optional;
import pt.isep.bmc.issue.application.error.NotFoundException;
import pt.isep.bmc.issue.application.idempotency.IdempotentExecutor;
import pt.isep.bmc.issue.application.port.in.LinkIssuesUseCase;
import pt.isep.bmc.issue.application.port.out.AssociationRepository;
import pt.isep.bmc.issue.application.port.out.IdempotencyRecord;
import pt.isep.bmc.issue.application.port.out.IdempotencyScope;
import pt.isep.bmc.issue.application.port.out.IdempotencyStore;
import pt.isep.bmc.issue.application.port.out.IssueRepository;
import pt.isep.bmc.issue.application.port.out.MembershipRepository;
import pt.isep.bmc.issue.application.port.out.ReportRepository;
import pt.isep.bmc.issue.application.port.out.TransactionRunner;
import pt.isep.bmc.issue.domain.issue.AssociationDecision;
import pt.isep.bmc.issue.domain.issue.AssociationStatus;
import pt.isep.bmc.issue.domain.issue.Issue;
import pt.isep.bmc.issue.domain.issue.IssueHistoryEntry;
import pt.isep.bmc.issue.domain.issue.IssueId;
import pt.isep.bmc.issue.domain.issue.IssueLinking;
import pt.isep.bmc.issue.domain.issue.IssueLinking.LinkingOutcome;
import pt.isep.bmc.issue.domain.issue.IssuePair;
import pt.isep.bmc.issue.domain.issue.IssueTriage;
import pt.isep.bmc.issue.domain.membership.BuildingAccess;

/**
 * Stores a decision about two issues that may be the same fault, the next
 * version and a history entry of both, and the idempotency record in
 * <b>one</b> transaction (US-05). A rejected decision stores nothing. It writes
 * no event and asks for no notification: neither issue changes state, and
 * Dispatch has nothing to do.
 *
 * <p>Concurrency as in {@link CloseIssueService}, with two issues: both are
 * locked, the lower ID first, whichever of the two the decision was made on. So
 * two administrators who decide the same pair from its two sides wait for each
 * other instead of deadlocking, and the second gets {@code VERSION_CONFLICT}.
 */
public final class LinkIssuesService implements LinkIssuesUseCase {

    public static final String OPERATION = "POST /issues/{id}/associations";
    static final Duration KEY_RETENTION = Duration.ofHours(24);
    private static final int OK = 200;

    private final MembershipRepository memberships;
    private final IssueRepository issues;
    private final ReportRepository reports;
    private final AssociationRepository associations;
    private final IdempotencyStore idempotency;
    private final IdempotentExecutor idempotent;
    private final Clock clock;

    public LinkIssuesService(
            TransactionRunner transactions,
            MembershipRepository memberships,
            IssueRepository issues,
            ReportRepository reports,
            AssociationRepository associations,
            IdempotencyStore idempotency,
            Clock clock) {
        this.memberships = memberships;
        this.issues = issues;
        this.reports = reports;
        this.associations = associations;
        this.idempotency = idempotency;
        this.idempotent = new IdempotentExecutor(transactions, idempotency);
        this.clock = clock;
    }

    @Override
    public LinkReceipt decide(LinkIssuesCommand command) {
        IdempotencyScope scope = new IdempotencyScope(command.actor(), OPERATION, command.idempotencyKey());
        String requestHash = IdempotentExecutor.fingerprint(command.issueId(), command.expectedVersion(),
                command.rawOtherIssueId(), command.otherVersion(), command.action(), command.reason());
        Instant now = clock.instant().truncatedTo(ChronoUnit.MILLIS);
        return idempotent.execute(scope, requestHash, now, () -> apply(command, scope, requestHash, now),
                record -> replay(command, record, now));
    }

    private LinkReceipt apply(LinkIssuesCommand command, IdempotencyScope scope, String requestHash, Instant now) {
        // First write, as in the other decisions: a retry with the same key waits here,
        // and any rejection below rolls this row back.
        idempotency.record(new IdempotencyRecord(scope, requestHash, OK, command.issueId().value(),
                command.expectedVersion() + 1, now, now.plus(KEY_RETENTION)));

        Optional<IssuePair> pair = command.otherIssueId()
                .filter(other -> !other.equals(command.issueId()))
                .map(other -> IssuePair.of(command.issueId(), other));
        Optional<Issue> issue;
        Optional<Issue> other = Optional.empty();
        if (pair.isEmpty()) {
            issue = issues.findForUpdate(command.issueId());
        } else {
            Optional<Issue> first = issues.findForUpdate(pair.get().first());
            Optional<Issue> second = issues.findForUpdate(pair.get().second());
            boolean issueIsFirst = pair.get().first().equals(command.issueId());
            issue = issueIsFirst ? first : second;
            other = issueIsFirst ? second : first;
        }
        Issue subject = issue.orElseThrow(NotFoundException::new);
        BuildingAccess access = BuildingAccess.of(command.actor(), memberships.findByUser(command.actor()), now);
        boolean callerReported = reports.existsByIssueAndAuthor(subject.id(), command.actor());
        Optional<AssociationStatus> current = pair.flatMap(associations::statusOf);

        LinkingOutcome outcome = IssueLinking.decide(access, subject, callerReported, command.otherIssueId(),
                command.rawOtherIssueId(), other, command.expectedVersion(), command.otherVersion(), command.action(),
                command.reason(), current, issues.nextHistorySequence(subject.id()),
                other.map(found -> issues.nextHistorySequence(found.id())).orElse(1), now);

        issues.update(outcome.issue());
        issues.update(outcome.other());
        associations.add(outcome.decision());
        for (IssueHistoryEntry entry : outcome.history()) {
            issues.appendHistory(entry);
        }
        return LinkReceipt.of(subject.id(), outcome.decision(), false);
    }

    /** The stored receipt, for a caller who may still decide on this issue, as in {@link CloseIssueService}. */
    private LinkReceipt replay(LinkIssuesCommand command, IdempotencyRecord record, Instant now) {
        IssueId issueId = new IssueId(record.resourceId());
        Issue issue = issues.find(issueId)
                .orElseThrow(() -> new IllegalStateException("idempotency record points at a missing issue"));
        IssueTriage.authorise(
                BuildingAccess.of(command.actor(), memberships.findByUser(command.actor()), now),
                issue,
                reports.existsByIssueAndAuthor(issueId, command.actor()));
        AssociationDecision decision = associations.find(issueId, record.resourceVersion())
                .orElseThrow(() -> new IllegalStateException("idempotency record points at a missing decision"));
        return LinkReceipt.of(issueId, decision, true);
    }
}
