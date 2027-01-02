package pt.isep.bmc.issue.application.port.out;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import pt.isep.bmc.issue.application.query.AssociationView;
import pt.isep.bmc.issue.domain.issue.ComparableIssue;
import pt.isep.bmc.issue.domain.issue.IssueId;

/**
 * Reads issues with their report text, to compare them (US-05). For
 * administrators of the building only: the caller checks that first.
 */
public interface DuplicateReadModel {

    Optional<ComparableIssue> findComparable(IssueId id);

    /**
     * Other open issues of the subject's building and area, created from
     * {@code from} to {@code to}; when there are more than {@code limit}, the
     * ones closest in time to the subject.
     */
    List<ComparableIssue> findOpenInSameArea(ComparableIssue subject, Instant from, Instant to, int limit);

    /** The issues linked to this one, or rejected as a duplicate of it, newest decision first. */
    List<AssociationView> findAssociations(IssueId id);
}
