package pt.isep.bmc.issue.application.command;

import java.util.Objects;
import pt.isep.bmc.issue.application.idempotency.IdempotencyKey;
import pt.isep.bmc.issue.domain.issue.ClosureAction;
import pt.isep.bmc.issue.domain.issue.IssueId;
import pt.isep.bmc.issue.domain.membership.UserId;

/**
 * An administrator's closure decision as received (US-09-02): every field is
 * unchecked text, validated by the domain.
 *
 * @param action          resolve, cancel or reopen
 * @param kind            for a resolution: {@code validated} or {@code manual}
 * @param reasonCode      for a reopening: why, as a code
 * @param reason          the justification; optional only for a validated resolution
 * @param expectedVersion the issue version the decision was based on ({@code If-Match})
 */
public record CloseIssueCommand(
        ClosureAction action,
        UserId actor,
        IdempotencyKey idempotencyKey,
        IssueId issueId,
        long expectedVersion,
        String kind,
        String reasonCode,
        String reason,
        String correlationId) {

    public CloseIssueCommand {
        Objects.requireNonNull(action, "action");
        Objects.requireNonNull(actor, "actor");
        Objects.requireNonNull(idempotencyKey, "idempotencyKey");
        Objects.requireNonNull(issueId, "issueId");
        Objects.requireNonNull(correlationId, "correlationId");
    }

    public static CloseIssueCommand resolve(UserId actor, IdempotencyKey key, IssueId issueId, long expectedVersion,
                                            String kind, String reason, String correlationId) {
        return new CloseIssueCommand(ClosureAction.RESOLVED, actor, key, issueId, expectedVersion, kind, null, reason,
                correlationId);
    }

    public static CloseIssueCommand cancel(UserId actor, IdempotencyKey key, IssueId issueId, long expectedVersion,
                                           String reason, String correlationId) {
        return new CloseIssueCommand(ClosureAction.CANCELLED, actor, key, issueId, expectedVersion, null, null, reason,
                correlationId);
    }

    public static CloseIssueCommand reopen(UserId actor, IdempotencyKey key, IssueId issueId, long expectedVersion,
                                           String reasonCode, String reason, String correlationId) {
        return new CloseIssueCommand(ClosureAction.REOPENED, actor, key, issueId, expectedVersion, null, reasonCode,
                reason, correlationId);
    }

    /** The reason may quote a private report: never printed. */
    @Override
    public String toString() {
        return "CloseIssueCommand[action=" + action.value() + ", issueId=" + issueId + ", expectedVersion="
                + expectedVersion + "]";
    }
}
