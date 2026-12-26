package pt.isep.bmc.issue.application.query;

import java.time.Instant;
import java.util.Objects;
import java.util.Optional;
import pt.isep.bmc.issue.domain.building.AreaId;
import pt.isep.bmc.issue.domain.issue.IssueCategory;
import pt.isep.bmc.issue.domain.issue.IssueId;
import pt.isep.bmc.issue.domain.issue.IssueState;
import pt.isep.bmc.issue.domain.issue.IssueUrgency;

/**
 * What the building's figures (US-25, #218) need to know about one issue: no
 * report text, no reason, nobody's identity.
 *
 * @param areaLabel       the area the issue is about, shown in the attention list
 * @param firstDecidedAt  when an administrator first decided its category and urgency, or empty while undecided
 * @param resolvedAt      when an administrator last resolved it, or empty if never; read only while it is resolved
 * @param criticalSignal  whether Issue's own critical check raised at least one signal
 */
public record IssueFacts(
        IssueId issueId,
        AreaId areaId,
        String areaLabel,
        IssueState state,
        Optional<IssueCategory> category,
        Optional<IssueUrgency> urgency,
        Instant createdAt,
        Optional<Instant> firstDecidedAt,
        Optional<Instant> resolvedAt,
        boolean criticalSignal) {

    public IssueFacts {
        Objects.requireNonNull(issueId, "issueId");
        Objects.requireNonNull(areaId, "areaId");
        Objects.requireNonNull(areaLabel, "areaLabel");
        Objects.requireNonNull(state, "state");
        Objects.requireNonNull(category, "category");
        Objects.requireNonNull(urgency, "urgency");
        Objects.requireNonNull(createdAt, "createdAt");
        Objects.requireNonNull(firstDecidedAt, "firstDecidedAt");
        Objects.requireNonNull(resolvedAt, "resolvedAt");
    }

    /** A critical-check signal, or a decided urgency of high or critical. */
    public boolean urgent() {
        return criticalSignal || urgency.filter(u -> u == IssueUrgency.HIGH || u == IssueUrgency.CRITICAL).isPresent();
    }

    /** Received, or with a suggestion that no administrator has confirmed yet. */
    public boolean awaitingTriage() {
        return state == IssueState.RECEIVED || state == IssueState.IN_TRIAGE;
    }

    /** Dispatch is working on it: from coordination to the resident's validation. */
    public boolean underWay() {
        return switch (state) {
            case IN_COORDINATION, SCHEDULED, IN_PROGRESS, AWAITING_VALIDATION -> true;
            default -> false;
        };
    }
}
