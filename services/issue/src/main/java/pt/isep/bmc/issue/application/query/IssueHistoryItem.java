package pt.isep.bmc.issue.application.query;

import java.time.Instant;
import java.util.Objects;
import java.util.Optional;
import pt.isep.bmc.issue.domain.dispatch.VisitWindow;
import pt.isep.bmc.issue.domain.issue.HistoryVisibility;
import pt.isep.bmc.issue.domain.issue.IssueCategory;
import pt.isep.bmc.issue.domain.issue.IssueId;
import pt.isep.bmc.issue.domain.issue.IssueUrgency;
import pt.isep.bmc.issue.domain.issue.SuggestionOrigin;
import pt.isep.bmc.issue.domain.issue.TriageReason;

/**
 * One history entry as a caller may see it. Never says who acted, only in
 * which role.
 *
 * @param type     wire value, for example {@code triage_decided}
 * @param category the decided category on a triage decision, or the suggested one on a suggestion
 * @param origin   who suggested, on a suggestion only
 * @param applied  on a suggestion only: whether it moved the issue to {@code in_triage}; false for a late one
 * @param reason   internal, present only for administrators of the building: the reason of a triage decision or
 *                 of a closure decision (resolution, cancellation, reopening) or of one about a duplicate
 * @param code     the code of the rule that matched on a critical alert, Dispatch's code on its events, the
 *                 resolution kind on {@code issue_resolved}, the reason code on {@code issue_reopened}
 * @param relatedIssue internal, on a decision about a duplicate only: the other issue
 */
public record IssueHistoryItem(
        int sequence,
        String type,
        HistoryVisibility visibility,
        String actorRole,
        Instant occurredAt,
        Optional<IssueCategory> category,
        Optional<IssueUrgency> urgency,
        Optional<TriageReason> reason,
        Optional<SuggestionOrigin> origin,
        Optional<Boolean> applied,
        Optional<String> code,
        Optional<VisitWindow> window,
        Optional<IssueId> relatedIssue) {

    public IssueHistoryItem {
        Objects.requireNonNull(type, "type");
        Objects.requireNonNull(visibility, "visibility");
        Objects.requireNonNull(actorRole, "actorRole");
        Objects.requireNonNull(occurredAt, "occurredAt");
        Objects.requireNonNull(category, "category");
        Objects.requireNonNull(urgency, "urgency");
        Objects.requireNonNull(reason, "reason");
        Objects.requireNonNull(origin, "origin");
        Objects.requireNonNull(applied, "applied");
        Objects.requireNonNull(code, "code");
        Objects.requireNonNull(window, "window");
        Objects.requireNonNull(relatedIssue, "relatedIssue");
    }

    /**
     * The same entry as residents see it: without the decision's reason and without a code, such as why a
     * contractor declined or why an intervention was cancelled.
     */
    public IssueHistoryItem withoutInternalDetails() {
        return new IssueHistoryItem(sequence, type, visibility, actorRole, occurredAt, category, urgency, Optional.empty(),
                origin, applied, Optional.empty(), window, Optional.empty());
    }
}
