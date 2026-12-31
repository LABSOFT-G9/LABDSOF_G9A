package pt.isep.bmc.issue.domain.issue;

import java.util.Objects;

/**
 * Two different issues, in no order: the pair of A and B is the pair of B and
 * A, so a link is stored once whichever issue it was made from (US-05).
 * {@code first} is the one whose ID sorts first, which is also the order the
 * two issues are locked in.
 */
public record IssuePair(IssueId first, IssueId second) {

    public IssuePair {
        Objects.requireNonNull(first, "first");
        Objects.requireNonNull(second, "second");
        if (first.toString().compareTo(second.toString()) >= 0) {
            throw new IllegalArgumentException("a pair is two different issues, the lower ID first");
        }
    }

    /** @throws IllegalArgumentException when both are the same issue */
    public static IssuePair of(IssueId one, IssueId other) {
        return one.toString().compareTo(other.toString()) < 0 ? new IssuePair(one, other) : new IssuePair(other, one);
    }
}
