package pt.isep.bmc.issue.domain.issue;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import pt.isep.bmc.issue.domain.dispatch.InterventionProjection;
import pt.isep.bmc.issue.domain.dispatch.InterventionState;
import pt.isep.bmc.issue.domain.event.DomainEvent;
import pt.isep.bmc.issue.domain.event.IssueCancelled;
import pt.isep.bmc.issue.domain.event.IssueReopened;
import pt.isep.bmc.issue.domain.event.IssueResolved;
import pt.isep.bmc.issue.domain.event.IssueStateChanged;
import pt.isep.bmc.issue.domain.membership.BuildingAccess;
import pt.isep.bmc.issue.domain.shared.FieldViolation;
import pt.isep.bmc.issue.domain.shared.InterventionEndingException;
import pt.isep.bmc.issue.domain.shared.ValidationException;

/**
 * Resolving, cancelling and reopening an issue (US-09-02, technical design
 * 3.1): only an administrator of the issue's building decides. Issue records
 * the decision and tells Dispatch through its events; it never calls Dispatch
 * or the calendar.
 *
 * <p>Checks run in a fixed order, and nothing is produced unless all pass:
 * <ol>
 *   <li>who may act ({@link IssueTriage#authorise}): {@code 404} for a caller
 *       who cannot see the issue, {@code 403} for one who sees it but does not
 *       administer the building;</li>
 *   <li>invalid fields, all of them at once ({@link ValidationException});</li>
 *   <li>a stale version, then a state that does not allow the change
 *       ({@link Issue#resolve}, {@link Issue#cancel}, {@link Issue#reopen});</li>
 *   <li>for a reopening, an earlier intervention still being cancelled
 *       ({@link InterventionEndingException}).</li>
 * </ol>
 *
 * <p><b>The intervention of a resolved issue.</b> Dispatch closes a
 * {@code completion_reported} intervention when the issue is resolved or
 * cancelled, and sends no event for it (US-09-01). Issue applies the same rule
 * to its own copy here, in the same transaction, so a reopened issue has no
 * active intervention left and a new one can be approved. Any other active
 * intervention is cancelled by Dispatch, whose events Issue still follows
 * after the closure.
 */
public final class IssueClosing {

    static final String FIELD_KIND = "kind";
    static final String FIELD_REASON = "reason";
    static final String FIELD_REASON_CODE = "reasonCode";

    private IssueClosing() {
    }

    /**
     * {@code POST /issues/{id}/closure}: {@code validated} from
     * {@code awaiting_validation}, with an optional reason; {@code manual} from
     * any open state, with a required justification.
     *
     * @param interventions every intervention Issue knows for the issue
     */
    public static ClosingOutcome resolve(
            BuildingAccess access, Issue issue, boolean callerReported, long expectedVersion, String rawKind,
            String rawReason, List<InterventionProjection> interventions, int sequence, String areaLabel,
            Instant now) {
        IssueTriage.authorise(access, issue, callerReported);

        List<FieldViolation> violations = new ArrayList<>();
        Optional<ResolutionKind> kind = Optional.empty();
        if (rawKind == null || rawKind.isBlank()) {
            violations.add(new FieldViolation(FIELD_KIND, "required"));
        } else {
            kind = ResolutionKind.fromValue(rawKind);
            if (kind.isEmpty()) {
                violations.add(new FieldViolation(FIELD_KIND, "invalid"));
            }
        }
        boolean reasonRequired = kind.isEmpty() || kind.get() == ResolutionKind.MANUAL;
        Optional<TriageReason> reason = reason(rawReason, reasonRequired, violations);
        if (!violations.isEmpty()) {
            throw new ValidationException(violations);
        }

        Issue resolved = issue.resolve(expectedVersion, kind.orElseThrow(), now);
        Optional<InterventionProjection> active = active(interventions);
        ClosureDecision decision = new ClosureDecision(resolved.id(), ClosureAction.RESOLVED, kind, Optional.empty(),
                reason, access.userId(), resolved.version(), now);
        return new ClosingOutcome(resolved, decision,
                IssueHistoryEntry.closure(resolved, sequence, ClosureAction.RESOLVED),
                List.of(new IssueResolved(resolved.id(), resolved.buildingId(), resolved.version(), kind.get(),
                                active.map(InterventionProjection::interventionId), now),
                        IssueStateChanged.of(resolved, areaLabel)),
                active.flatMap(intervention -> closedWithTheIssue(intervention, now)));
    }

    /** {@code POST /issues/{id}/cancellation}: from any open state, with a required reason. */
    public static ClosingOutcome cancel(
            BuildingAccess access, Issue issue, boolean callerReported, long expectedVersion, String rawReason,
            List<InterventionProjection> interventions, int sequence, String areaLabel, Instant now) {
        IssueTriage.authorise(access, issue, callerReported);

        List<FieldViolation> violations = new ArrayList<>();
        Optional<TriageReason> reason = reason(rawReason, true, violations);
        if (!violations.isEmpty()) {
            throw new ValidationException(violations);
        }

        Issue cancelled = issue.cancel(expectedVersion, now);
        Optional<InterventionProjection> active = active(interventions);
        ClosureDecision decision = new ClosureDecision(cancelled.id(), ClosureAction.CANCELLED, Optional.empty(),
                Optional.empty(), reason, access.userId(), cancelled.version(), now);
        return new ClosingOutcome(cancelled, decision,
                IssueHistoryEntry.closure(cancelled, sequence, ClosureAction.CANCELLED),
                List.of(new IssueCancelled(cancelled.id(), cancelled.buildingId(), cancelled.version(),
                                active.map(InterventionProjection::interventionId), now),
                        IssueStateChanged.of(cancelled, areaLabel)),
                active.flatMap(intervention -> closedWithTheIssue(intervention, now)));
    }

    /**
     * {@code POST /issues/{id}/reopening}: a {@code resolved} issue goes back
     * to {@code in_triage}, with a reason code and a reason. Refused while an
     * earlier intervention is still being cancelled.
     */
    public static ClosingOutcome reopen(
            BuildingAccess access, Issue issue, boolean callerReported, long expectedVersion, String rawReasonCode,
            String rawReason, List<InterventionProjection> interventions, int sequence, String areaLabel,
            Instant now) {
        IssueTriage.authorise(access, issue, callerReported);

        List<FieldViolation> violations = new ArrayList<>();
        Optional<ReopenReason> code = Optional.empty();
        if (rawReasonCode == null || rawReasonCode.isBlank()) {
            violations.add(new FieldViolation(FIELD_REASON_CODE, "required"));
        } else {
            code = ReopenReason.fromValue(rawReasonCode);
            if (code.isEmpty()) {
                violations.add(new FieldViolation(FIELD_REASON_CODE, "invalid"));
            }
        }
        Optional<TriageReason> reason = reason(rawReason, true, violations);
        if (!violations.isEmpty()) {
            throw new ValidationException(violations);
        }

        Issue reopened = issue.reopen(expectedVersion, now);
        if (active(interventions).isPresent()) {
            throw new InterventionEndingException();
        }
        ClosureDecision decision = new ClosureDecision(reopened.id(), ClosureAction.REOPENED, Optional.empty(), code,
                reason, access.userId(), reopened.version(), now);
        return new ClosingOutcome(reopened, decision,
                IssueHistoryEntry.closure(reopened, sequence, ClosureAction.REOPENED),
                List.of(new IssueReopened(reopened.id(), reopened.buildingId(), reopened.version(), code.get(), now),
                        IssueStateChanged.of(reopened, areaLabel)),
                Optional.empty());
    }

    /** The intervention that has not ended, if any: Dispatch keeps at most one per issue. */
    static Optional<InterventionProjection> active(List<InterventionProjection> interventions) {
        return interventions.stream().filter(intervention -> !intervention.state().isTerminal()).findFirst();
    }

    /**
     * Dispatch closes a {@code completion_reported} intervention with the
     * issue and sends no event for it: Issue's copy follows here. The version
     * stays the last one Dispatch sent.
     */
    private static Optional<InterventionProjection> closedWithTheIssue(InterventionProjection active, Instant now) {
        if (active.state() != InterventionState.COMPLETION_REPORTED) {
            return Optional.empty();
        }
        return Optional.of(new InterventionProjection(active.interventionId(), active.issueId(),
                InterventionState.CLOSED, active.lastVersion(), active.contractorUserId(), active.firstAppliedAt(),
                now));
    }

    private static Optional<TriageReason> reason(String raw, boolean required, List<FieldViolation> violations) {
        if (!required && (raw == null || raw.isBlank())) {
            return Optional.empty();
        }
        Optional<String> invalid = TriageReason.violation(raw);
        if (invalid.isPresent()) {
            violations.add(new FieldViolation(FIELD_REASON, invalid.get()));
            return Optional.empty();
        }
        return Optional.of(TriageReason.of(raw));
    }

    /**
     * What a closure decision produces, written in one transaction.
     *
     * @param endedIntervention Issue's copy of the intervention that ends with the issue, to save
     */
    public record ClosingOutcome(
            Issue issue,
            ClosureDecision decision,
            IssueHistoryEntry history,
            List<DomainEvent> events,
            Optional<InterventionProjection> endedIntervention) {
    }
}
