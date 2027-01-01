package pt.isep.bmc.issue.application.query;

import java.util.List;
import java.util.Objects;
import pt.isep.bmc.issue.domain.issue.ComparableIssue;
import pt.isep.bmc.issue.domain.issue.DuplicateCandidate;

/**
 * What an administrator needs to review an issue's possible duplicates
 * (US-05): the issue with its own reports, the candidates nobody decided about
 * yet, and the pairs already decided.
 */
public record DuplicateReview(
        ComparableIssue subject, List<DuplicateCandidate> candidates, List<AssociationView> associations) {

    public DuplicateReview {
        Objects.requireNonNull(subject, "subject");
        candidates = List.copyOf(candidates);
        associations = List.copyOf(associations);
    }
}
