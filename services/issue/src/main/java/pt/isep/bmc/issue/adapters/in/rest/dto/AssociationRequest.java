package pt.isep.bmc.issue.adapters.in.rest.dto;

/**
 * Body of {@code POST /issues/{id}/associations} (US-05). {@code action} is
 * {@code confirm}, {@code reject} or {@code undo}; the reason (1 to 500
 * characters) is always required. {@code otherVersion} is the version of the
 * other issue the administrator was looking at, as {@code If-Match} is of this one.
 */
public record AssociationRequest(String otherIssueId, Long otherVersion, String action, String reason) {

    /** The reason may quote a private report: never printed. */
    @Override
    public String toString() {
        return "AssociationRequest[reason=redacted]";
    }
}
