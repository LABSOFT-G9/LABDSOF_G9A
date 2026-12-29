package pt.isep.bmc.issue.adapters.in.rest.dto;

import java.util.List;

/** {@code GET /issues/{id}/history}: entries oldest first. */
public record IssueHistoryResponse(List<Entry> items) {

    /**
     * @param actorRole {@code resident}, {@code administrator}, {@code contractor} or {@code system}; never who
     * @param category  the decided category on {@code triage_decided}, the suggested one on
     *                  {@code triage_suggested}, otherwise {@code null}
     * @param reason    internal: {@code null} for residents
     * @param origin    on {@code triage_suggested} only: {@code ai}, {@code rules} or {@code fallback}
     * @param applied   on {@code triage_suggested} and Dispatch entries: {@code false} for a suggestion or
     *                  an event that arrived late and changed nothing; otherwise {@code null}
     * @param code      on {@code critical_alert_raised}: the code of the rule that matched; on Dispatch
     *                  entries: the decision, the reason code or the booking state. Internal: {@code null}
     *                  for residents
     * @param window    on {@code booking_confirmed} and {@code booking_confirmed_manually}: the booked window
     * @param relatedIssueId on {@code duplicate_linked}, {@code duplicate_rejected} and {@code duplicate_undone}:
     *                  the other issue. Those entries are internal
     */
    public record Entry(
            int sequence,
            String type,
            String visibility,
            String actorRole,
            String occurredAt,
            String category,
            String urgency,
            String reason,
            String origin,
            Boolean applied,
            String code,
            Window window,
            String relatedIssueId) {

        @Override
        public String toString() {
            return "Entry[sequence=" + sequence + ", type=" + type + ", reason=redacted]";
        }
    }

    /** The booked window of a {@code booking_confirmed} or {@code booking_confirmed_manually} entry. */
    public record Window(String start, String end) {
    }
}
