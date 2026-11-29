package pt.isep.bmc.issue.application.port.out;

import java.time.Instant;
import java.util.List;
import pt.isep.bmc.issue.domain.issue.IssueId;
import pt.isep.bmc.issue.domain.membership.UserId;

/**
 * A user's own choice to be notified about an issue (US-04): no row means not
 * subscribed. Call these while holding the issue's lock.
 */
public interface SubscriptionRepository {

    boolean exists(IssueId issueId, UserId userId);

    void add(IssueId issueId, UserId userId, Instant subscribedAt);

    void remove(IssueId issueId, UserId userId);

    /** Every user subscribed to the issue, whether or not they may still see it (US-10-03 checks). */
    List<UserId> findByIssue(IssueId issueId);
}
