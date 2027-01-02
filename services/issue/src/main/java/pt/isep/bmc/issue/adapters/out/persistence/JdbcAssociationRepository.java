package pt.isep.bmc.issue.adapters.out.persistence;

import java.time.LocalDateTime;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import pt.isep.bmc.issue.application.port.out.AssociationRepository;
import pt.isep.bmc.issue.domain.issue.AssociationAction;
import pt.isep.bmc.issue.domain.issue.AssociationDecision;
import pt.isep.bmc.issue.domain.issue.AssociationStatus;
import pt.isep.bmc.issue.domain.issue.IssueId;
import pt.isep.bmc.issue.domain.issue.IssuePair;
import pt.isep.bmc.issue.domain.issue.TriageReason;
import pt.isep.bmc.issue.domain.membership.UserId;

/** {@code association_decisions} and {@code issue_associations} (V9), in the caller's transaction. */
@Repository
class JdbcAssociationRepository implements AssociationRepository {

    private final JdbcClient jdbc;

    JdbcAssociationRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public Optional<AssociationStatus> statusOf(IssuePair pair) {
        return jdbc.sql("""
                        SELECT status FROM issue_associations
                         WHERE first_issue_id = :first AND second_issue_id = :second
                        """)
                .param("first", pair.first().toString())
                .param("second", pair.second().toString())
                .query(String.class)
                .optional()
                .map(AssociationStatus::fromValue);
    }

    @Override
    public void add(AssociationDecision decision) {
        jdbc.sql("""
                        INSERT INTO association_decisions
                            (first_issue_id, first_version, second_issue_id, second_version, action, reason,
                             decided_by, decided_at)
                        VALUES (:first, :firstVersion, :second, :secondVersion, :action, :reason, :by, :at)
                        """)
                .param("first", decision.pair().first().toString())
                .param("firstVersion", decision.firstVersion())
                .param("second", decision.pair().second().toString())
                .param("secondVersion", decision.secondVersion())
                .param("action", decision.action().value())
                .param("reason", decision.reason().value())
                .param("by", decision.decidedBy().value())
                .param("at", Timestamps.toColumn(decision.decidedAt()))
                .update();
        jdbc.sql("DELETE FROM issue_associations WHERE first_issue_id = :first AND second_issue_id = :second")
                .param("first", decision.pair().first().toString())
                .param("second", decision.pair().second().toString())
                .update();
        decision.resultingStatus().ifPresent(status -> jdbc.sql("""
                        INSERT INTO issue_associations (first_issue_id, second_issue_id, status, first_version)
                        VALUES (:first, :second, :status, :firstVersion)
                        """)
                .param("first", decision.pair().first().toString())
                .param("second", decision.pair().second().toString())
                .param("status", status.value())
                .param("firstVersion", decision.firstVersion())
                .update());
    }

    @Override
    public Optional<AssociationDecision> find(IssueId issueId, long resultingVersion) {
        return jdbc.sql("""
                        SELECT first_issue_id, first_version, second_issue_id, second_version, action, reason,
                               decided_by, decided_at
                          FROM association_decisions
                         WHERE (first_issue_id = :issue AND first_version = :version)
                            OR (second_issue_id = :issue AND second_version = :version)
                        """)
                .param("issue", issueId.toString())
                .param("version", resultingVersion)
                .query((rs, n) -> new AssociationDecision(
                        new IssuePair(id(rs.getString("first_issue_id")), id(rs.getString("second_issue_id"))),
                        rs.getLong("first_version"),
                        rs.getLong("second_version"),
                        AssociationAction.fromValue(rs.getString("action")).orElseThrow(),
                        TriageReason.restore(rs.getString("reason")),
                        new UserId(rs.getString("decided_by")),
                        Timestamps.fromColumn(rs.getObject("decided_at", LocalDateTime.class))))
                .optional();
    }

    private static IssueId id(String value) {
        return new IssueId(UUID.fromString(value));
    }
}
