package pt.isep.bmc.issue.it;

import static org.assertj.core.api.Assertions.assertThat;
import static pt.isep.bmc.issue.support.Fixtures.*;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import pt.isep.bmc.issue.support.Api.Response;
import pt.isep.bmc.issue.support.IntegrationTestSupport;

/** US-25 (#218) on real MySQL: {@code GET /buildings/{id}/kpis}, for the building's administrators only. */
class BuildingKpisIT extends IntegrationTestSupport {

    @Test
    void anAdministratorGetsTheBuildingsFiguresWithoutTextsOrIdentities() {
        String decided = submitIssue(RESIDENT_A1, BUILDING_A, AREA_A_GARAGE);
        String waiting = submitIssue(RESIDENT_A2, BUILDING_A, AREA_A_UNIT);
        String cancelled = submitIssue(RESIDENT_A1, BUILDING_A, AREA_A_HALL);
        String resolved = submitIssue(RESIDENT_A2, BUILDING_A, AREA_A_HALL);
        submitIssue(RESIDENT_B1, BUILDING_B, AREA_B_GARAGE);
        assertThat(triage(ADMIN_A, decided, 1, "plumbing", "normal", "Leak in the garage").status()).isEqualTo(200);
        jdbc.sql("UPDATE issues SET state = 'cancelled' WHERE id = :id").param("id", cancelled).update();
        // Resolved by hand an hour after the report, as US-09-02 records it.
        jdbc.sql("UPDATE issues SET state = 'resolved', version = 2 WHERE id = :id").param("id", resolved).update();
        jdbc.sql("""
                        INSERT INTO closure_decisions (issue_id, resulting_version, action, resolution_kind, reason,
                                                       decided_by, decided_at)
                        SELECT id, 2, 'resolved', 'manual', 'Fixed before the visit', :admin,
                               DATE_ADD(created_at, INTERVAL 1 HOUR)
                          FROM issues WHERE id = :id
                        """).param("id", resolved).param("admin", ADMIN_A).update();

        Response response = api.get("/buildings/" + BUILDING_A + "/kpis", tokens.token(ADMIN_A));

        assertThat(response.status()).isEqualTo(200);
        Map<String, Object> kpis = response.json();
        assertThat(kpis).containsEntry("buildingId", BUILDING_A)
                .containsEntry("total", 4)
                .containsEntry("open", 2)
                .containsEntry("awaitingTriage", 1)
                .containsEntry("underWay", 0)
                .containsEntry("resolved", 1)
                .containsEntry("cancelled", 1)
                .containsEntry("medianTimeToCloseSeconds", 3600);
        assertThat(kpis.get("asOf")).isNotNull();
        assertThat(kpis.get("medianOpenAgeSeconds")).isNotNull();
        assertThat(kpis.get("medianTimeToTriageSeconds")).as("one decided issue").isNotNull();
        assertThat(map(kpis.get("byState"))).containsEntry("received", 1).containsEntry("triaged", 1)
                .containsEntry("cancelled", 1).containsEntry("resolved", 1).containsEntry("scheduled", 0).hasSize(9);
        assertThat(map(kpis.get("byCategory"))).containsEntry("plumbing", 1).containsEntry("untriaged", 1)
                .containsEntry("lift", 0).hasSize(7);
        assertThat(list(kpis.get("openByArea"))).containsExactlyInAnyOrder(
                Map.of("areaId", AREA_A_GARAGE, "areaLabel", label(AREA_A_GARAGE), "open", 1),
                Map.of("areaId", AREA_A_HALL, "areaLabel", label(AREA_A_HALL), "open", 0),
                Map.of("areaId", AREA_A_UNIT, "areaLabel", label(AREA_A_UNIT), "open", 1));
        // The waiting issue is in the attention list; the closed one never is. Building B never.
        List<Object> attention = list(kpis.get("attention"));
        assertThat(attention).extracting(item -> map(item).get("issueId")).contains(waiting)
                .doesNotContain(cancelled, resolved);
        assertThat(map(attention.getFirst()).keySet())
                .containsExactlyInAnyOrder("issueId", "areaLabel", "state", "createdAt", "urgent");

        assertThat(response.body()).doesNotContain(TEXT, "Leak in the garage", "Fixed before the visit", RESIDENT_A1, RESIDENT_A2, ADMIN_A);
    }

    @Test
    void residentsOtherAdministratorsAndStrangersGetNotFound() {
        submitIssue(RESIDENT_A1, BUILDING_A, AREA_A_GARAGE);

        for (String sub : List.of(RESIDENT_A1, RESIDENT_A2, ADMIN_B, CONTRACTOR, REVOKED_ADMIN_A, PLATFORM_STAFF,
                STRANGER)) {
            assertThat(api.get("/buildings/" + BUILDING_A + "/kpis", tokens.token(sub)).status()).as(sub)
                    .isEqualTo(404);
        }
        assertThat(api.get("/buildings/nope/kpis", tokens.token(ADMIN_A)).status()).isEqualTo(404);
        assertThat(api.get("/buildings/" + BUILDING_A + "/kpis", null).status()).isEqualTo(401);
    }

    @Test
    void anEmptyBuildingHasZerosAndNoMedians() {
        Map<String, Object> kpis = api.get("/buildings/" + BUILDING_A + "/kpis", tokens.token(ADMIN_A)).json();
        assertThat(kpis).containsEntry("total", 0).containsEntry("open", 0);
        assertThat(kpis.get("medianOpenAgeSeconds")).isNull();
        assertThat(kpis.get("medianTimeToTriageSeconds")).isNull();
        assertThat(kpis.get("medianTimeToCloseSeconds")).isNull();
        assertThat(list(kpis.get("attention"))).isEmpty();
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> map(Object json) {
        return (Map<String, Object>) json;
    }

    @SuppressWarnings("unchecked")
    private static List<Object> list(Object json) {
        return (List<Object>) json;
    }

    private String label(String areaId) {
        return jdbc.sql("SELECT label FROM areas WHERE id = :id").param("id", areaId).query(String.class).single();
    }
}
