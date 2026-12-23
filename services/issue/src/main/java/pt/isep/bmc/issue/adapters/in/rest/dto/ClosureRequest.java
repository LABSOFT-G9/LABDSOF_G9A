package pt.isep.bmc.issue.adapters.in.rest.dto;

/**
 * Body of {@code POST /issues/{id}/closure} (US-09-02). {@code kind} is
 * {@code validated} or {@code manual}; the reason (1 to 500 characters) is
 * required for {@code manual} and optional for {@code validated}.
 */
public record ClosureRequest(String kind, String reason) {

    /** The reason may quote a private report: never printed. */
    @Override
    public String toString() {
        return "ClosureRequest[kind=" + kind + ", reason=redacted]";
    }
}
