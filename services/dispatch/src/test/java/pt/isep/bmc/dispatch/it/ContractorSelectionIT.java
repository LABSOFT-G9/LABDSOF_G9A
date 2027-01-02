package pt.isep.bmc.dispatch.it;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static pt.isep.bmc.dispatch.support.Fixtures.*;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessException;
import pt.isep.bmc.dispatch.support.Api;
import pt.isep.bmc.dispatch.support.IntegrationTestSupport;

/** US-06 and US-12: {@code GET /contractors?issueId=}. */
class ContractorSelectionIT extends IntegrationTestSupport {

    @Test
    void anAdministratorSeesTheEligibleContractorsInTheDocumentedOrderWithTheCriteria() {
        String issueId = triagedPlumbingIssue();

        var response = api.get("/contractors?issueId=" + issueId, tokens.token(ADMIN_A));

        assertThat(response.status()).isEqualTo(200);
        Map<String, Object> body = response.json();
        assertThat(body).containsEntry("issueId", issueId);
        assertThat(body.get("criteria")).isEqualTo(Map.of(
                "category", "plumbing",
                "issueState", "triaged",
                "dispatchable", true,
                "eligibility", List.of("active", "specialisation", "coverage:building"),
                "order", List.of("displayName", "contractorId"),
                "ranking", ranking(false)));
        List<Map<String, Object>> items = items(body);
        assertThat(items).extracting(item -> item.get("contractorId"))
                .as("by name, then the tie by ID; B-only, inactive and electrical left out")
                .containsExactly(AQUA_PLUMBERS, PLUMBING_CO, PLUMBING_CO_TWIN);
        assertThat(items.getFirst()).containsEntry("displayName", "Aqua Plumbers")
                .containsEntry("synthetic", true)
                .containsEntry("specialisations", List.of("plumbing"))
                .containsEntry("matched", List.of("specialisation:plumbing", "coverage:building"))
                .containsEntry("unknown", List.of("price", "distance", "availability"))
                .containsEntry("price", null).containsEntry("distance", null).containsEntry("availability", null)
                .containsEntry("score", null)
                .doesNotContainKeys("userId", "coverage");
    }

    @Test
    void contractorsWithCurrentDataAreRankedAndTheOthersFollowUnranked() {
        String issueId = triagedPlumbingIssue();
        compare(PLUMBING_CO, "55.00", "4.0", "available", 1);
        compare(AQUA_PLUMBERS, "40.00", "18.0", "limited", 1);
        compare(PLUMBING_CO_TWIN, "10.00", "1.0", "available", 24 * 8);
        compare(INACTIVE_PLUMBING, "1.00", "0.0", "available", 1);

        var response = api.get("/contractors?issueId=" + issueId, tokens.token(ADMIN_A));

        assertThat(response.status()).isEqualTo(200);
        assertThat(Api.map(response.json().get("criteria")))
                .containsEntry("order", List.of("score", "displayName", "contractorId"))
                .containsEntry("ranking", ranking(true));
        List<Map<String, Object>> items = items(response.json());
        assertThat(items).extracting(item -> item.get("contractorId"))
                .as("the best score first, the stale one last, the inactive one never")
                .containsExactly(PLUMBING_CO, AQUA_PLUMBERS, PLUMBING_CO_TWIN);
        assertThat(items.getFirst())
                .containsEntry("score", Map.of(
                        "total", "77.7", "price", "31.7", "distance", "26.0", "availability", "20.0"))
                .containsEntry("unknown", List.of()).containsEntry("stale", List.of());
        assertThat(Api.map(items.getFirst().get("price")))
                .containsEntry("amount", "55.00").containsEntry("currency", "EUR").containsKey("updatedAt");
        assertThat(Api.map(items.getFirst().get("distance"))).containsEntry("km", "4.0").containsKey("updatedAt");
        assertThat(Api.map(items.getFirst().get("availability"))).containsEntry("level", "available");
        assertThat(items.getLast()).containsEntry("score", null).containsEntry("stale", List.of("availability"));

        assertThat(api.get("/contractors?issueId=" + issueId, tokens.token(ADMIN_A)).json())
                .as("the same answer again").isEqualTo(response.json());
        for (String table : List.of("interventions", "bookings", "outbox")) {
            assertThat(jdbc.sql("SELECT COUNT(*) FROM " + table).query(Long.class).single())
                    .as("ranking creates and sends nothing: " + table).isZero();
        }
        assertThat(draft(ADMIN_A, issueId, PLUMBING_CO_TWIN).status())
                .as("an unranked contractor may still be selected").isEqualTo(201);
    }

    @Test
    void theDatabaseRefusesInvalidRankingData() {
        for (String change : List.of("price_per_visit_eur = 0, price_updated_at = UTC_TIMESTAMP(6)",
                "price_per_visit_eur = 10", "availability = 'maybe', availability_updated_at = UTC_TIMESTAMP(6)",
                "availability = 'available'")) {
            assertThatThrownBy(() -> jdbc.sql("UPDATE contractors SET " + change).update())
                    .as(change).isInstanceOf(DataAccessException.class);
        }
        for (String change : List.of("distance_km = -1, distance_updated_at = UTC_TIMESTAMP(6)", "distance_km = 1")) {
            assertThatThrownBy(() -> jdbc.sql("UPDATE contractor_coverage SET " + change).update())
                    .as(change).isInstanceOf(DataAccessException.class);
        }
    }

    @Test
    void anIssueWithoutADecidedCategoryHasNobodyEligibleAndSaysWhy() {
        String issueId = UUID.randomUUID().toString();
        events.issueStateChanged(issueId, BUILDING_A, "received", 1, false, null);

        var response = api.get("/contractors?issueId=" + issueId, tokens.token(ADMIN_A));

        assertThat(response.status()).isEqualTo(200);
        assertThat(items(response.json())).isEmpty();
        assertThat(Api.map(response.json().get("criteria"))).containsEntry("category", null)
                .containsEntry("dispatchable", false).containsEntry("issueState", "received");
    }

    @Test
    void noCandidateInTheBuildingGivesAnEmptyList() {
        String issueId = UUID.randomUUID().toString();
        events.issueStateChanged(issueId, BUILDING_B, "triaged", 2, true, "lift");

        var response = api.get("/contractors?issueId=" + issueId, tokens.token(ADMIN_B));

        assertThat(response.status()).isEqualTo(200);
        assertThat(items(response.json())).isEmpty();
    }

    @Test
    void residentsContractorsOtherAdministratorsAndUnknownIssuesGet404() {
        String issueId = triagedPlumbingIssue();
        for (String sub : List.of(RESIDENT_A1, CONTRACTOR, ADMIN_B)) {
            var response = api.get("/contractors?issueId=" + issueId, tokens.token(sub));
            assertThat(response.status()).as(sub).isEqualTo(404);
            assertThat(response.json()).containsEntry("code", "NOT_FOUND");
        }
        assertThat(api.get("/contractors?issueId=" + UUID.randomUUID(), tokens.token(ADMIN_A)).status())
                .isEqualTo(404);
    }

    @Test
    void aRevokedAdministratorLosesAccessAsSoonAsTheRevocationIsApplied() {
        String issueId = triagedPlumbingIssue();
        events.revoked(MEMBERSHIP_ADMIN_A, ADMIN_A, BUILDING_A, "administrator", 2);

        assertThat(api.get("/contractors?issueId=" + issueId, tokens.token(ADMIN_A)).status()).isEqualTo(404);
    }

    @Test
    void theIssueIdIsRequiredAndMustBeAUuid() {
        var missing = api.get("/contractors", tokens.token(ADMIN_A));
        assertThat(missing.status()).isEqualTo(400);
        assertThat(missing.json().get("errors")).isEqualTo(List.of(Map.of("field", "issueId", "reason", "required")));
        assertThat(api.get("/contractors?issueId=garage", tokens.token(ADMIN_A)).json().get("errors"))
                .isEqualTo(List.of(Map.of("field", "issueId", "reason", "invalid_format")));
    }

    /** What the ranking compares for a contractor in Building A, with the availability's age in hours. */
    private void compare(String contractor, String price, String km, String availability, int ageHours) {
        jdbc.sql("""
                        UPDATE contractors SET price_per_visit_eur = ?, price_updated_at = UTC_TIMESTAMP(6),
                            availability = ?, availability_updated_at = UTC_TIMESTAMP(6) - INTERVAL ? HOUR
                        WHERE id = ?
                        """)
                .params(price, availability, ageHours, contractor).update();
        jdbc.sql("""
                        UPDATE contractor_coverage SET distance_km = ?, distance_updated_at = UTC_TIMESTAMP(6)
                        WHERE contractor_id = ? AND building_id = ?
                        """)
                .params(km, contractor, BUILDING_A).update();
    }

    private static Map<String, Object> ranking(boolean applied) {
        Map<String, Object> ranking = new HashMap<>();
        ranking.put("applied", applied);
        ranking.put("fallbackReason", applied ? null : "fewer_than_two_comparable");
        ranking.put("weights", Map.of("price", 50, "distance", 30, "availability", 20));
        ranking.put("priceScaleEur", "150");
        ranking.put("distanceScaleKm", "30");
        ranking.put("availabilityMaxDays", 7);
        return ranking;
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> items(Map<String, Object> body) {
        return (List<Map<String, Object>>) body.get("items");
    }
}
