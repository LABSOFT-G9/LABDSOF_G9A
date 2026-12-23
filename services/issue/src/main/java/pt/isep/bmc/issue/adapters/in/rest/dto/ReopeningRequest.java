package pt.isep.bmc.issue.adapters.in.rest.dto;

/**
 * Body of {@code POST /issues/{id}/reopening} (US-09-02). {@code reasonCode}
 * is {@code problem_returned}, {@code work_incomplete},
 * {@code closed_by_mistake} or {@code other}; the reason is 1 to 500
 * characters.
 */
public record ReopeningRequest(String reasonCode, String reason) {

    /** The reason may quote a private report: never printed. */
    @Override
    public String toString() {
        return "ReopeningRequest[reasonCode=" + reasonCode + ", reason=redacted]";
    }
}
