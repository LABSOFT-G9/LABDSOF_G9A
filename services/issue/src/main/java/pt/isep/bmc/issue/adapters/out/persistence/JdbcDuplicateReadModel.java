package pt.isep.bmc.issue.adapters.out.persistence;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import pt.isep.bmc.issue.application.port.out.DuplicateReadModel;
import pt.isep.bmc.issue.application.query.AssociationView;
import pt.isep.bmc.issue.domain.building.AreaId;
import pt.isep.bmc.issue.domain.building.BuildingId;
import pt.isep.bmc.issue.domain.issue.AssociationStatus;
import pt.isep.bmc.issue.domain.issue.ComparableIssue;
import pt.isep.bmc.issue.domain.issue.IssueId;
import pt.isep.bmc.issue.domain.issue.IssueState;
import pt.isep.bmc.issue.domain.issue.TriageReason;
import pt.isep.bmc.issue.domain.report.ReportText;

/** Issues with their report text, for the duplicate rules (US-05). The building and area are part of the query. */
@Repository
class JdbcDuplicateReadModel implements DuplicateReadModel {

    private static final String SELECT = """
            SELECT i.id, i.building_id, i.area_id, a.label AS area_label, i.state, i.version, i.created_at, i.category
              FROM issues i
              JOIN areas a ON a.id = i.area_id
            """;

    private static final List<String> OPEN_STATES = Arrays.stream(IssueState.values())
            .filter(IssueState::isOpen)
            .map(IssueState::value)
            .toList();

    private final JdbcClient jdbc;

    JdbcDuplicateReadModel(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public Optional<ComparableIssue> findComparable(IssueId id) {
        return withReports(jdbc.sql(SELECT + " WHERE i.id = :id")
                .param("id", id.toString())
                .query(JdbcDuplicateReadModel::issue)
                .list()).stream().findFirst();
    }

    @Override
    public List<ComparableIssue> findOpenInSameArea(ComparableIssue subject, Instant from, Instant to, int limit) {
        return withReports(jdbc.sql(SELECT + """
                         WHERE i.building_id = :building
                           AND i.area_id = :area
                           AND i.id <> :id
                           AND i.state IN (:open)
                           AND i.created_at BETWEEN :from AND :to
                         ORDER BY ABS(TIMESTAMPDIFF(SECOND, i.created_at, :at)), i.id
                         LIMIT :limit
                        """)
                .param("building", subject.buildingId().toString())
                .param("area", subject.areaId().toString())
                .param("id", subject.id().toString())
                .param("open", OPEN_STATES)
                .param("from", Timestamps.toColumn(from))
                .param("to", Timestamps.toColumn(to))
                .param("at", Timestamps.toColumn(subject.createdAt()))
                .param("limit", limit)
                .query(JdbcDuplicateReadModel::issue)
                .list());
    }

    @Override
    public List<AssociationView> findAssociations(IssueId id) {
        return jdbc.sql("""
                        SELECT i.id, i.version, i.state, a.label AS area_label, i.created_at,
                               s.status, d.decided_at, d.reason
                          FROM issue_associations s
                          JOIN association_decisions d
                            ON d.first_issue_id = s.first_issue_id AND d.first_version = s.first_version
                          JOIN issues i
                            ON i.id = CASE WHEN s.first_issue_id = :id THEN s.second_issue_id ELSE s.first_issue_id END
                          JOIN areas a ON a.id = i.area_id
                         WHERE s.first_issue_id = :id OR s.second_issue_id = :id
                         ORDER BY d.decided_at DESC, i.id
                        """)
                .param("id", id.toString())
                .query((rs, n) -> new AssociationView(
                        new IssueId(UUID.fromString(rs.getString("id"))),
                        rs.getLong("version"),
                        IssueState.fromValue(rs.getString("state")),
                        rs.getString("area_label"),
                        Timestamps.fromColumn(rs.getObject("created_at", LocalDateTime.class)),
                        AssociationStatus.fromValue(rs.getString("status")),
                        Timestamps.fromColumn(rs.getObject("decided_at", LocalDateTime.class)),
                        TriageReason.restore(rs.getString("reason"))))
                .list();
    }

    private static ComparableIssue issue(ResultSet rs, int row) throws SQLException {
        return new ComparableIssue(
                new IssueId(UUID.fromString(rs.getString("id"))),
                new BuildingId(UUID.fromString(rs.getString("building_id"))),
                new AreaId(UUID.fromString(rs.getString("area_id"))),
                rs.getString("area_label"),
                IssueState.fromValue(rs.getString("state")),
                rs.getLong("version"),
                Timestamps.fromColumn(rs.getObject("created_at", LocalDateTime.class)),
                Optional.ofNullable(rs.getString("category")).map(PersistenceMapper::category),
                List.of());
    }

    /** One more query for all of them: their reports, oldest first. */
    private List<ComparableIssue> withReports(List<ComparableIssue> issues) {
        if (issues.isEmpty()) {
            return issues;
        }
        Map<String, List<ReportText>> byIssue = jdbc.sql("""
                        SELECT issue_id, text FROM reports WHERE issue_id IN (:ids) ORDER BY submitted_at, id
                        """)
                .param("ids", issues.stream().map(issue -> issue.id().toString()).toList())
                .query((rs, n) -> Map.entry(rs.getString("issue_id"), ReportText.restore(rs.getString("text"))))
                .list()
                .stream()
                .collect(Collectors.groupingBy(
                        Map.Entry::getKey, Collectors.mapping(Map.Entry::getValue, Collectors.toList())));
        return issues.stream()
                .map(issue -> new ComparableIssue(issue.id(), issue.buildingId(), issue.areaId(), issue.areaLabel(),
                        issue.state(), issue.version(), issue.createdAt(), issue.category(),
                        byIssue.getOrDefault(issue.id().toString(), List.of())))
                .toList();
    }
}
