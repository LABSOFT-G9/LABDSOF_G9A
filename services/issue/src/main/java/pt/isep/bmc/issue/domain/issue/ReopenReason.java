package pt.isep.bmc.issue.domain.issue;

import java.util.Optional;

/**
 * Why a resolved issue was reopened, as a code: {@code IssueReopened} and its
 * notification carry the code, never the administrator's text (technical
 * design 4.4; settled in US-09-02).
 */
public enum ReopenReason {
    /** The fault came back after the work. */
    PROBLEM_RETURNED("problem_returned"),
    /** The work turned out to be incomplete. */
    WORK_INCOMPLETE("work_incomplete"),
    /** The issue was closed by mistake. */
    CLOSED_BY_MISTAKE("closed_by_mistake"),
    OTHER("other");

    private final String value;

    ReopenReason(String value) {
        this.value = value;
    }

    public String value() {
        return value;
    }

    public static Optional<ReopenReason> fromValue(String value) {
        for (ReopenReason reason : values()) {
            if (reason.value.equals(value)) {
                return Optional.of(reason);
            }
        }
        return Optional.empty();
    }
}
