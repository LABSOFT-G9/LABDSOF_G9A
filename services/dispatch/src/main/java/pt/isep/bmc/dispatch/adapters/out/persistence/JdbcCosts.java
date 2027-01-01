package pt.isep.bmc.dispatch.adapters.out.persistence;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDateTime;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import pt.isep.bmc.dispatch.application.port.out.CostRepository;
import pt.isep.bmc.dispatch.domain.intervention.CostAction;
import pt.isep.bmc.dispatch.domain.intervention.CostRecord;
import pt.isep.bmc.dispatch.domain.intervention.InterventionId;
import pt.isep.bmc.dispatch.domain.shared.UserId;

/** Cost records through plain SQL: inserts only, written under the intervention's lock. */
@Repository
class JdbcCosts implements CostRepository {

    private final JdbcClient jdbc;

    JdbcCosts(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public void add(CostRecord cost) {
        jdbc.sql("""
                        INSERT INTO intervention_costs
                          (intervention_id, number, amount, currency, source, action, reason, recorded_by, recorded_at,
                           intervention_version)
                        VALUES (:intervention, :number, :amount, :currency, :source, :action, :reason, :by, :at, :version)
                        """)
                .param("intervention", cost.interventionId().toString())
                .param("number", cost.number())
                .param("amount", cost.amount())
                .param("currency", cost.currency())
                .param("source", cost.source())
                .param("action", cost.action().value())
                .param("reason", cost.reason().orElse(null))
                .param("by", cost.recordedBy().value())
                .param("at", Timestamps.toColumn(cost.recordedAt()))
                .param("version", cost.interventionVersion())
                .update();
    }

    /** A locking read, so it sees the record of the transaction that held the intervention's lock before. */
    @Override
    public Optional<CostRecord> findLatestCost(InterventionId interventionId) {
        return jdbc.sql("""
                        SELECT * FROM intervention_costs WHERE intervention_id = :id
                         ORDER BY number DESC LIMIT 1 FOR UPDATE
                        """)
                .param("id", interventionId.toString())
                .query(JdbcCosts::row)
                .optional();
    }

    @Override
    public Optional<CostRecord> findCostAt(InterventionId interventionId, long interventionVersion) {
        return jdbc.sql("""
                        SELECT * FROM intervention_costs
                         WHERE intervention_id = :id AND intervention_version = :version
                        """)
                .param("id", interventionId.toString())
                .param("version", interventionVersion)
                .query(JdbcCosts::row)
                .optional();
    }

    private static CostRecord row(ResultSet rs, int n) throws SQLException {
        return new CostRecord(
                new InterventionId(UUID.fromString(rs.getString("intervention_id"))),
                rs.getInt("number"),
                rs.getBigDecimal("amount"),
                rs.getString("currency"),
                rs.getString("source"),
                CostAction.fromValue(rs.getString("action")),
                Optional.ofNullable(rs.getString("reason")),
                new UserId(rs.getString("recorded_by")),
                Timestamps.fromColumn(rs.getObject("recorded_at", LocalDateTime.class)),
                rs.getLong("intervention_version"));
    }
}
