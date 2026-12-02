package pt.isep.bmc.issue.adapters.in.rest.dto;

/** Body of {@code POST /issues/{id}/cancellation} (US-09-02). The reason is 1 to 500 characters. */
public record CancellationRequest(String reason) {

    /** The reason may quote a private report: never printed. */
    @Override
    public String toString() {
        return "CancellationRequest[reason=redacted]";
    }
}
