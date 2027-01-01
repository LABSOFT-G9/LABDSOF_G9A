package pt.isep.bmc.issue.application.port.in;

import pt.isep.bmc.issue.application.query.DuplicateReview;
import pt.isep.bmc.issue.domain.issue.IssueId;
import pt.isep.bmc.issue.domain.membership.UserId;

/** {@code GET /issues/{id}/duplicate-candidates} (technical design 4.2, US-05). */
public interface ReviewDuplicatesQuery {

    /** For administrators of the issue's building only: it returns report text. */
    DuplicateReview review(UserId actor, IssueId issueId);
}
