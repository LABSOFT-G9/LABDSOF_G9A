package pt.isep.bmc.issue.application.port.out;

import java.util.Optional;
import pt.isep.bmc.issue.domain.issue.ClosureDecision;
import pt.isep.bmc.issue.domain.issue.IssueId;

/** Closure decisions are appended, never changed: a reopening is a new decision. */
public interface ClosureDecisionRepository {

    void add(ClosureDecision decision);

    /** The decision that produced this version of the issue, if any. */
    Optional<ClosureDecision> find(IssueId issueId, long resultingVersion);
}
