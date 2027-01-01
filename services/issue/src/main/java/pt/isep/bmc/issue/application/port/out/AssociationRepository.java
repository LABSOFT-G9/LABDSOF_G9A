package pt.isep.bmc.issue.application.port.out;

import java.util.Optional;
import pt.isep.bmc.issue.domain.issue.AssociationDecision;
import pt.isep.bmc.issue.domain.issue.AssociationStatus;
import pt.isep.bmc.issue.domain.issue.IssueId;
import pt.isep.bmc.issue.domain.issue.IssuePair;

/**
 * Decisions about pairs of issues (US-05): each is appended and never changed,
 * and the pair's status now follows from the last one.
 */
public interface AssociationRepository {

    /** What holds for the pair now; empty when nothing is decided or it was undone. */
    Optional<AssociationStatus> statusOf(IssuePair pair);

    /** Appends the decision and makes its result the pair's status. */
    void add(AssociationDecision decision);

    /** The decision that produced this version of the issue, whichever of the pair it is. */
    Optional<AssociationDecision> find(IssueId issueId, long resultingVersion);
}
