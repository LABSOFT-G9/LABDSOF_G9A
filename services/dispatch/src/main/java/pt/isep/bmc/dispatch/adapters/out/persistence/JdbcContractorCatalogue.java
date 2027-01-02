package pt.isep.bmc.dispatch.adapters.out.persistence;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import pt.isep.bmc.dispatch.application.port.out.ContractorCatalogue;
import pt.isep.bmc.dispatch.domain.contractor.Availability;
import pt.isep.bmc.dispatch.domain.contractor.Contractor;
import pt.isep.bmc.dispatch.domain.contractor.ContractorId;
import pt.isep.bmc.dispatch.domain.contractor.RankingFacts;
import pt.isep.bmc.dispatch.domain.shared.BuildingId;
import pt.isep.bmc.dispatch.domain.shared.UserId;

/** The catalogue in plain SQL: contractors with their specialisations and coverage. */
@Repository
class JdbcContractorCatalogue implements ContractorCatalogue {

    private final JdbcClient jdbc;

    JdbcContractorCatalogue(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public Optional<Contractor> find(ContractorId id) {
        return load(List.of(id.toString())).stream().findFirst();
    }

    @Override
    public List<Contractor> findCovering(BuildingId building) {
        List<String> ids = jdbc.sql("SELECT contractor_id FROM contractor_coverage WHERE building_id = :building")
                .param("building", building.toString())
                .query(String.class)
                .list();
        return ids.isEmpty() ? List.of() : load(ids);
    }

    private List<Contractor> load(List<String> ids) {
        Map<String, Set<String>> specialisations = new HashMap<>();
        jdbc.sql("SELECT contractor_id, category FROM contractor_specialisations WHERE contractor_id IN (:ids)")
                .param("ids", ids)
                .query((rs, n) -> specialisations.computeIfAbsent(rs.getString("contractor_id"), k -> new HashSet<>())
                        .add(rs.getString("category")))
                .list();
        Map<String, Set<BuildingId>> coverage = new HashMap<>();
        jdbc.sql("SELECT contractor_id, building_id FROM contractor_coverage WHERE contractor_id IN (:ids)")
                .param("ids", ids)
                .query((rs, n) -> coverage.computeIfAbsent(rs.getString("contractor_id"), k -> new HashSet<>())
                        .add(new BuildingId(UUID.fromString(rs.getString("building_id")))))
                .list();
        return jdbc.sql("SELECT id, user_id, display_name, active, synthetic FROM contractors WHERE id IN (:ids)")
                .param("ids", ids)
                .query((rs, n) -> {
                    String id = rs.getString("id");
                    return new Contractor(
                            new ContractorId(UUID.fromString(id)),
                            Optional.ofNullable(rs.getString("user_id")).map(UserId::new),
                            rs.getString("display_name"),
                            specialisations.getOrDefault(id, Set.of()),
                            coverage.getOrDefault(id, Set.of()),
                            rs.getBoolean("active"),
                            rs.getBoolean("synthetic"));
                })
                .list();
    }

    @Override
    public Map<ContractorId, RankingFacts> findRankingFacts(BuildingId building) {
        Map<ContractorId, RankingFacts> facts = new HashMap<>();
        jdbc.sql("""
                        SELECT c.id, c.price_per_visit_eur, c.price_updated_at, c.availability, c.availability_updated_at,
                               v.distance_km, v.distance_updated_at
                        FROM contractor_coverage v JOIN contractors c ON c.id = v.contractor_id
                        WHERE v.building_id = :building
                        """)
                .param("building", building.toString())
                .query((rs, n) -> facts.put(
                        new ContractorId(UUID.fromString(rs.getString("id"))),
                        new RankingFacts(
                                rs.getBigDecimal("price_per_visit_eur") == null
                                        ? Optional.empty()
                                        : Optional.of(new RankingFacts.Price(
                                                rs.getBigDecimal("price_per_visit_eur"),
                                                instant(rs, "price_updated_at"))),
                                rs.getBigDecimal("distance_km") == null
                                        ? Optional.empty()
                                        : Optional.of(new RankingFacts.Distance(
                                                rs.getBigDecimal("distance_km"), instant(rs, "distance_updated_at"))),
                                rs.getString("availability") == null
                                        ? Optional.empty()
                                        : Optional.of(new RankingFacts.AvailabilityIndication(
                                                Availability.of(rs.getString("availability")),
                                                instant(rs, "availability_updated_at"))))))
                .list();
        return facts;
    }

    private static Instant instant(ResultSet rs, String column) throws SQLException {
        return Timestamps.fromColumn(rs.getObject(column, LocalDateTime.class));
    }

    @Override
    public Optional<String> findCalendarRef(ContractorId id) {
        return jdbc.sql("SELECT calendar_ref FROM contractors WHERE id = :id")
                .param("id", id.toString())
                .query((rs, n) -> Optional.ofNullable(rs.getString("calendar_ref")))
                .optional()
                .flatMap(ref -> ref)
                .filter(ref -> !ref.isBlank());
    }
}
