package pt.isep.bmc.issue.adapters.in.rest.dto;

import java.util.List;

/**
 * {@code GET /issues/{id}/duplicate-candidates} (US-05), for administrators of
 * the building only.
 *
 * @param version      the issue's version; also in the {@code ETag} header
 * @param source       who suggests: always {@code rules}
 * @param rulesVersion the rule set that compared them
 * @param windowDays   how far apart in time two issues may be
 * @param reports      the text of the issue's own reports, to compare with
 * @param candidates   issues that may be the same fault and that nobody decided about, the closest match first
 * @param associations the pairs already decided, the newest first
 */
public record DuplicateCandidatesResponse(
        String issueId,
        long version,
        String source,
        String rulesVersion,
        long windowDays,
        List<String> reports,
        List<Candidate> candidates,
        List<Association> associations) {

    /** Report texts are private: never printed. */
    @Override
    public String toString() {
        return "DuplicateCandidatesResponse[issueId=" + issueId + "]";
    }

    /**
     * Why it is suggested: the same area, {@code hoursApart}, {@code sharedWords}
     * (as written in this issue's reports) and {@code sameCategory}.
     */
    public record Candidate(
            String issueId,
            long version,
            String state,
            String areaLabel,
            String createdAt,
            long hoursApart,
            List<String> sharedWords,
            boolean sameCategory,
            List<String> reports) {

        /** Report texts are private: never printed. */
        @Override
        public String toString() {
            return "Candidate[issueId=" + issueId + "]";
        }
    }

    /** @param status {@code linked} or {@code rejected} */
    public record Association(
            String issueId,
            long version,
            String state,
            String areaLabel,
            String createdAt,
            String status,
            String decidedAt,
            String reason) {

        /** The reason may quote a private report: never printed. */
        @Override
        public String toString() {
            return "Association[issueId=" + issueId + ", status=" + status + ", reason=redacted]";
        }
    }
}
