package pt.isep.bmc.issue.domain.issue;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import pt.isep.bmc.issue.domain.membership.BuildingAccess;
import pt.isep.bmc.issue.domain.shared.AccessDeniedException;
import pt.isep.bmc.issue.domain.shared.AssociationConflictException;
import pt.isep.bmc.issue.domain.shared.FieldViolation;
import pt.isep.bmc.issue.domain.shared.ValidationException;

/**
 * Confirming, rejecting and undoing that two issues are the same fault (US-05):
 * only an administrator of their building decides. A decision links the two
 * issues, or records that they differ, and nothing else: neither is merged,
 * closed or reprioritised, no report changes and nothing is sent to Dispatch.
 *
 * <p>Checks run in a fixed order, and nothing is produced unless all pass:
 * <ol>
 *   <li>who may act ({@link IssueTriage#authorise}): {@code 404}, then {@code 403};</li>
 *   <li>invalid fields, all of them at once ({@link ValidationException});</li>
 *   <li>the other issue: unknown, or of another building, is {@code 404} alike, so the answer
 *       says nothing about other buildings;</li>
 *   <li>a stale version of either issue ({@link Issue#recordAssociation});</li>
 *   <li>what is already decided about the pair ({@link AssociationConflictException}).</li>
 * </ol>
 *
 * <p>Both issues move to their next version, so a decision made from a page
 * that did not show this one is refused, whichever of the two issues it was
 * made on.
 */
public final class IssueLinking {

    static final String FIELD_OTHER_ISSUE = "otherIssueId";
    static final String FIELD_OTHER_VERSION = "otherVersion";
    static final String FIELD_ACTION = "action";
    static final String FIELD_REASON = "reason";

    private IssueLinking() {
    }

    /**
     * @param other           the other issue, if it exists; empty also when {@code otherId} is
     * @param otherId         the other issue's ID, or empty when the request has none that can be read
     * @param rawOtherId      the ID as received, to tell a missing one from an unreadable one
     * @param expectedVersion the version of {@code issue} the administrator was looking at ({@code If-Match})
     * @param otherVersion    the version of the other issue they were looking at, or {@code null}
     * @param current         what is decided about the pair now
     * @param sequence        the next history sequence of {@code issue}
     * @param otherSequence   the next history sequence of the other issue
     */
    public static LinkingOutcome decide(
            BuildingAccess access, Issue issue, boolean callerReported, Optional<IssueId> otherId, String rawOtherId,
            Optional<Issue> other, long expectedVersion, Long otherVersion, String rawAction, String rawReason,
            Optional<AssociationStatus> current, int sequence, int otherSequence, Instant now) {
        IssueTriage.authorise(access, issue, callerReported);

        List<FieldViolation> violations = new ArrayList<>();
        if (rawOtherId == null || rawOtherId.isBlank()) {
            violations.add(new FieldViolation(FIELD_OTHER_ISSUE, "required"));
        } else if (otherId.isEmpty()) {
            violations.add(new FieldViolation(FIELD_OTHER_ISSUE, "invalid_format"));
        } else if (otherId.get().equals(issue.id())) {
            violations.add(new FieldViolation(FIELD_OTHER_ISSUE, "same_issue"));
        }
        if (otherVersion == null) {
            violations.add(new FieldViolation(FIELD_OTHER_VERSION, "required"));
        } else if (otherVersion < Issue.INITIAL_VERSION) {
            violations.add(new FieldViolation(FIELD_OTHER_VERSION, "out_of_range"));
        }
        Optional<AssociationAction> action = AssociationAction.fromValue(rawAction);
        if (rawAction == null || rawAction.isBlank()) {
            violations.add(new FieldViolation(FIELD_ACTION, "required"));
        } else if (action.isEmpty()) {
            violations.add(new FieldViolation(FIELD_ACTION, "invalid"));
        }
        TriageReason.violation(rawReason).ifPresent(reason -> violations.add(new FieldViolation(FIELD_REASON, reason)));
        if (!violations.isEmpty()) {
            throw new ValidationException(violations);
        }

        Issue otherIssue = other.filter(found -> found.buildingId().equals(issue.buildingId()))
                .orElseThrow(AccessDeniedException::new);
        Issue changed = issue.recordAssociation(expectedVersion, now);
        Issue otherChanged = otherIssue.recordAssociation(otherVersion, now);
        AssociationAction decided = action.orElseThrow();
        // A linked pair is not rejected, nor a rejected one linked, in one step: undo first, on the record.
        if ((decided == AssociationAction.UNDO) == current.isEmpty()) {
            throw new AssociationConflictException(current.map(AssociationStatus::value).orElse(null));
        }

        IssuePair pair = IssuePair.of(changed.id(), otherChanged.id());
        boolean issueIsFirst = pair.first().equals(changed.id());
        AssociationDecision decision = new AssociationDecision(pair,
                (issueIsFirst ? changed : otherChanged).version(),
                (issueIsFirst ? otherChanged : changed).version(),
                decided, TriageReason.of(rawReason), access.userId(), now);
        return new LinkingOutcome(changed, otherChanged, decision,
                List.of(IssueHistoryEntry.association(changed, sequence, decided),
                        IssueHistoryEntry.association(otherChanged, otherSequence, decided)));
    }

    /** What a decision about a pair produces, written in one transaction. No event: neither issue changes state. */
    public record LinkingOutcome(
            Issue issue, Issue other, AssociationDecision decision, List<IssueHistoryEntry> history) {
    }
}
