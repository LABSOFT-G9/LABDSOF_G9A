package pt.isep.bmc.issue.adapters.out.persistence;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import pt.isep.bmc.issue.application.port.out.BuildingKpiReadModel;
import pt.isep.bmc.issue.application.query.IssueFacts;
import pt.isep.bmc.issue.domain.building.AreaId;
import pt.isep.bmc.issue.domain.building.BuildingId;
import pt.isep.bmc.issue.domain.issue.IssueId;
import pt.isep.bmc.issue.domain.issue.IssueState;

/**
 * One slim row per issue of a building for its figures (US-25, #218): no
 * report text, no reason, nobody's identity. Uses {@code ix_issues_building}.
 */
@Repository
class JdbcBuildingKpiReadModel implements BuildingKpiReadModel {

    private final JdbcClient jdbc;

    JdbcBuildingKpiReadModel(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public List<IssueFacts> findFacts(BuildingId building) {
        return jdbc.sql("""
                        SELECT i.id, i.area_id, a.label AS area_label, i.state, i.category, i.urgency, i.created_at,
                               (SELECT MIN(d.decided_at) FROM triage_decisions d
                                 WHERE d.issue_id = i.id) AS first_decided_at,
                               (SELECT MAX(c.decided_at) FROM closure_decisions c
                                 WHERE c.issue_id = i.id AND c.action = 'resolved') AS resolved_at,
                               EXISTS (SELECT 1 FROM issue_critical_signals c
                                        WHERE c.issue_id = i.id) AS critical_signal
                          FROM issues i
                          JOIN areas a ON a.id = i.area_id
                         WHERE i.building_id = :building
                         ORDER BY i.created_at, i.id
                        """)
                .param("building", building.toString())
                .query((rs, n) -> new IssueFacts(
                        new IssueId(UUID.fromString(rs.getString("id"))),
                        new AreaId(UUID.fromString(rs.getString("area_id"))),
                        rs.getString("area_label"),
                        IssueState.fromValue(rs.getString("state")),
                        Optional.ofNullable(rs.getString("category")).map(PersistenceMapper::category),
                        Optional.ofNullable(rs.getString("urgency")).map(PersistenceMapper::urgency),
                        Timestamps.fromColumn(rs.getObject("created_at", LocalDateTime.class)),
                        Optional.ofNullable(rs.getObject("first_decided_at", LocalDateTime.class))
                                .map(Timestamps::fromColumn),
                        Optional.ofNullable(rs.getObject("resolved_at", LocalDateTime.class))
                                .map(Timestamps::fromColumn),
                        rs.getBoolean("critical_signal")))
                .list();
    }
}
