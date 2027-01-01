package pt.isep.bmc.issue.adapters.in.rest.dto;

/**
 * {@code 200} of {@code POST /issues/{id}/associations} (US-05).
 *
 * @param version      the issue's new version; also in the {@code ETag} header
 * @param otherVersion the other issue's new version
 * @param status       {@code linked} or {@code rejected}; {@code null} after an undo
 */
public record AssociationReceiptResponse(
        String issueId, long version, String otherIssueId, long otherVersion, String status) {
}
