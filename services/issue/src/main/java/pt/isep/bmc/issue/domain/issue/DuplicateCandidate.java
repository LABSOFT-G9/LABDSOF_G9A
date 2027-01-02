package pt.isep.bmc.issue.domain.issue;

import java.time.Duration;
import java.util.List;
import java.util.Objects;

/**
 * An issue that may be the same fault as another one, and why the rules think
 * so (US-05). A suggestion for the administrator to check: it is not a
 * decision, and similar words are no proof.
 *
 * @param sharedWords  the words of the subject's reports that the other issue's reports also use, in
 *                     the order they were written. Private: they come from the report
 * @param apart        the time between the two issues
 * @param sameCategory an administrator decided the same category for both
 * @param overlap      how much of the shorter report is shared, 0 to 1. Only orders the list
 */
public record DuplicateCandidate(
        ComparableIssue issue, List<String> sharedWords, Duration apart, boolean sameCategory, double overlap) {

    public DuplicateCandidate {
        Objects.requireNonNull(issue, "issue");
        Objects.requireNonNull(apart, "apart");
        sharedWords = List.copyOf(sharedWords);
    }

    /** The shared words come from a private report: never printed. */
    @Override
    public String toString() {
        return "DuplicateCandidate[issue=" + issue.id() + "]";
    }
}
