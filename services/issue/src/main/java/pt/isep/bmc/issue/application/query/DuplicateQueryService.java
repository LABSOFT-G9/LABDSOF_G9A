package pt.isep.bmc.issue.application.query;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import pt.isep.bmc.issue.application.error.NotFoundException;
import pt.isep.bmc.issue.application.port.in.ReviewDuplicatesQuery;
import pt.isep.bmc.issue.application.port.out.DuplicateReadModel;
import pt.isep.bmc.issue.application.port.out.IssueRepository;
import pt.isep.bmc.issue.application.port.out.MembershipRepository;
import pt.isep.bmc.issue.application.port.out.ReportRepository;
import pt.isep.bmc.issue.application.port.out.TransactionRunner;
import pt.isep.bmc.issue.domain.issue.ComparableIssue;
import pt.isep.bmc.issue.domain.issue.DuplicateCandidate;
import pt.isep.bmc.issue.domain.issue.DuplicateRules;
import pt.isep.bmc.issue.domain.issue.Issue;
import pt.isep.bmc.issue.domain.issue.IssueId;
import pt.isep.bmc.issue.domain.issue.IssueTriage;
import pt.isep.bmc.issue.domain.membership.BuildingAccess;
import pt.isep.bmc.issue.domain.membership.UserId;

/**
 * An issue's possible duplicates, for its building's administrators (US-05).
 * Works them out when asked and stores nothing, so an unclear or empty result
 * never holds up reporting or triage. No report text is read before the caller
 * is known to administer the building.
 */
public final class DuplicateQueryService implements ReviewDuplicatesQuery {

    /** Most issues compared with one: far more than one area has open in the window. */
    static final int MAX_COMPARED = 200;

    private final TransactionRunner transactions;
    private final IssueRepository issues;
    private final MembershipRepository memberships;
    private final ReportRepository reports;
    private final DuplicateReadModel readModel;
    private final Clock clock;

    public DuplicateQueryService(
            TransactionRunner transactions,
            IssueRepository issues,
            MembershipRepository memberships,
            ReportRepository reports,
            DuplicateReadModel readModel,
            Clock clock) {
        this.transactions = transactions;
        this.issues = issues;
        this.memberships = memberships;
        this.reports = reports;
        this.readModel = readModel;
        this.clock = clock;
    }

    @Override
    public DuplicateReview review(UserId actor, IssueId issueId) {
        return transactions.readOnly(() -> {
            Instant now = clock.instant();
            Issue issue = issues.find(issueId).orElseThrow(NotFoundException::new);
            IssueTriage.authorise(BuildingAccess.of(actor, memberships.findByUser(actor), now), issue,
                    reports.existsByIssueAndAuthor(issueId, actor));

            ComparableIssue subject = readModel.findComparable(issueId).orElseThrow(NotFoundException::new);
            List<AssociationView> associations = readModel.findAssociations(issueId);
            return new DuplicateReview(subject, candidates(subject, associations), associations);
        });
    }

    private List<DuplicateCandidate> candidates(ComparableIssue subject, List<AssociationView> associations) {
        if (!subject.state().isOpen()) {
            return List.of();
        }
        Set<IssueId> decided = associations.stream().map(AssociationView::issueId).collect(Collectors.toSet());
        List<ComparableIssue> others = readModel.findOpenInSameArea(subject,
                        subject.createdAt().minus(DuplicateRules.WINDOW),
                        subject.createdAt().plus(DuplicateRules.WINDOW), MAX_COMPARED).stream()
                .filter(other -> !decided.contains(other.id()))
                .toList();
        return DuplicateRules.candidates(subject, others);
    }
}
