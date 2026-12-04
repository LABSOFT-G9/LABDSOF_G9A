package pt.isep.bmc.issue.adapters.in.rest.dto;

/**
 * {@code 200} of {@code POST /issues/{id}/closure}, {@code /cancellation} and
 * {@code /reopening} (US-09-02).
 *
 * @param state      {@code resolved}, {@code cancelled} or {@code in_triage}
 * @param version    the issue's new version; also in the {@code ETag} header
 * @param kind       on a closure: {@code validated} or {@code manual}; otherwise {@code null}
 * @param reasonCode on a reopening; otherwise {@code null}
 */
public record ClosureReceiptResponse(String issueId, String state, long version, String kind, String reasonCode) {
}
