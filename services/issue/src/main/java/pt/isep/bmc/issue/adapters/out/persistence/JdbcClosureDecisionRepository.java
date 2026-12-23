package pt.isep.bmc.issue.adapters.out.persistence;

import java.time.LocalDateTime;
import java.util.Optional;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import pt.isep.bmc.issue.application.port.out.ClosureDecisionRepository;
import pt.isep.bmc.issue.domain.issue.ClosureAction;
import pt.isep.bmc.issue.domain.issue.ClosureDecision;
import pt.isep.bmc.issue.domain.issue.IssueId;
import pt.isep.bmc.issue.domain.issue.ReopenReason;
import pt.isep.bmc.issue.domain.issue.ResolutionKind;
import pt.isep.bmc.issue.domain.issue.TriageReason;
import pt.isep.bmc.issue.domain.membership.UserId;

/** {@code closure_decisions} (V8), in the caller's transaction. */
@Repository
class JdbcClosureDecisionRepository implements ClosureDecisionRepository {

    private final JdbcClient jdbc;

    JdbcClosureDecisionRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public void add(ClosureDecision decision) {
        jdbc.sql("""
                        INSERT INTO closure_decisions
                            (issue_id, resulting_version, action, resolution_kind, reason_code, reason, decided_by,
                             decided_at)
                        VALUES (:issue, :version, :action, :kind, :code, :reason, :by, :at)
                        """)
                .param("issue", decision.issueId().toString())
                .param("version", decision.resultingVersion())
                .param("action", decision.action().value())
                .param("kind", decision.kind().map(ResolutionKind::value).orElse(null))
                .param("code", decision.reasonCode().map(ReopenReason::value).orElse(null))
                .param("reason", decision.reason().map(TriageReason::value).orElse(null))
                .param("by", decision.decidedBy().value())
                .param("at", Timestamps.toColumn(decision.decidedAt()))
                .update();
    }

    @Override
    public Optional<ClosureDecision> find(IssueId issueId, long resultingVersion) {
        return jdbc.sql("""
                        SELECT action, resolution_kind, reason_code, reason, decided_by, decided_at
                          FROM closure_decisions
                         WHERE issue_id = :issue AND resulting_version = :version
                        """)
                .param("issue", issueId.toString())
                .param("version", resultingVersion)
                .query((rs, n) -> new ClosureDecision(
                        issueId,
                        ClosureAction.fromValue(rs.getString("action")),
                        Optional.ofNullable(rs.getString("resolution_kind")).flatMap(ResolutionKind::fromValue),
                        Optional.ofNullable(rs.getString("reason_code")).flatMap(ReopenReason::fromValue),
                        Optional.ofNullable(rs.getString("reason")).map(TriageReason::restore),
                        new UserId(rs.getString("decided_by")),
                        resultingVersion,
                        Timestamps.fromColumn(rs.getObject("decided_at", LocalDateTime.class))))
                .optional();
    }
}
