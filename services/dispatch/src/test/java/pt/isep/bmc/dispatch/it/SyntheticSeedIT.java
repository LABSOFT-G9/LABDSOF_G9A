package pt.isep.bmc.dispatch.it;

import static org.assertj.core.api.Assertions.assertThat;
import static pt.isep.bmc.dispatch.support.Fixtures.*;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import javax.sql.DataSource;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.MethodOrderer;
import org.junit.jupiter.api.Order;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestMethodOrder;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.init.ScriptUtils;
import org.testcontainers.mysql.MySQLContainer;
import pt.isep.bmc.dispatch.support.Api;
import pt.isep.bmc.dispatch.support.TestDatabase;
import pt.isep.bmc.dispatch.support.TestTokens;

/**
 * BMC_SEED_SYNTHETIC=true loads the synthetic catalogue through Flyway, on a
 * fresh database, and nothing else: the administrators and the issues come
 * from Issue's events, as in the local stack (#154, row 13).
 */
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
class SyntheticSeedIT {

    private static final String ISSUE = "0199f2a0-0000-7000-8000-0000000a5001";
    private static final String STAND_IN = "0199f2a0-0000-7000-8000-00000000f001";
    private static MySQLContainer mysql;
    private static ConfigurableApplicationContext context;
    private static Api api;

    @BeforeAll
    static void start() {
        mysql = TestDatabase.newContainer();
        mysql.start();
        context = RestartIT.start(mysql);
        api = new Api(context.getEnvironment().getRequiredProperty("local.server.port", Integer.class));
        // What Issue publishes for its seed: the memberships, then a triaged plumbing issue in Building A.
        RestartIT.issueEvents(context).granted(MEMBERSHIP_ADMIN_A, ADMIN_A, BUILDING_A, "administrator", 1);
        RestartIT.issueEvents(context).granted(MEMBERSHIP_ADMIN_B, ADMIN_B, BUILDING_B, "administrator", 1);
        RestartIT.issueEvents(context).issueStateChanged(ISSUE, BUILDING_A, "triaged", 2, true, "plumbing");
    }

    @AfterAll
    static void stop() {
        context.close();
        mysql.stop();
    }

    @Test
    @Order(1) // before the test below adds the old stand-in issue again
    void theProjectionsHoldOnlyWhatIssuesEventsWrote() {
        var jdbc = context.getBean(JdbcClient.class);
        assertThat(jdbc.sql("SELECT membership_id FROM membership_projection").query(String.class).list())
                .as("none of the old stand-in memberships")
                .containsExactlyInAnyOrder(MEMBERSHIP_ADMIN_A, MEMBERSHIP_ADMIN_B);
        assertThat(jdbc.sql("SELECT issue_id FROM issue_projection").query(String.class).list())
                .as("no stand-in issue ...f001").containsExactly(ISSUE);
    }

    @Test
    @Order(Integer.MAX_VALUE)
    void theSeedRemovesTheOldStandInIssueUnlessAnInterventionWasMadeForIt() throws Exception {
        var jdbc = context.getBean(JdbcClient.class);
        // A database seeded before #154 row 13 holds the stand-in issue.
        RestartIT.issueEvents(context).issueStateChanged(STAND_IN, BUILDING_A, "triaged", 2, true, "plumbing");

        reapplySeed();
        assertThat(jdbc.sql("SELECT COUNT(*) FROM issue_projection WHERE issue_id = ?").param(STAND_IN)
                .query(Long.class).single()).as("removed").isZero();

        RestartIT.issueEvents(context).issueStateChanged(STAND_IN, BUILDING_A, "triaged", 2, true, "plumbing");
        assertThat(api.post("/interventions", TestTokens.get().token(ADMIN_A), UUID.randomUUID().toString(),
                Map.of("issueId", STAND_IN, "contractorId", "0199f2a0-0000-7000-8000-00000000e001",
                        "scopeExtract", "Seed check: leak above the garage light, level -1.",
                        "window", Map.of("start", "2099-11-05T09:00:00Z", "end", "2099-11-05T12:00:00Z"),
                        "terms", "Inspect and repair.")).status()).isEqualTo(201);

        reapplySeed();
        assertThat(jdbc.sql("SELECT COUNT(*) FROM issue_projection WHERE issue_id = ?").param(STAND_IN)
                .query(Long.class).single()).as("kept: an intervention was made for it").isEqualTo(1);
    }

    /** What Flyway does when the repeatable seed changes. */
    private static void reapplySeed() throws Exception {
        try (var connection = context.getBean(DataSource.class).getConnection()) {
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/seed/R__synthetic_fixtures.sql"));
        }
    }

    @Test
    void administratorAListsTheSeededContractorsOnceIssuesEventsArrive() {
        var response = api.get("/contractors?issueId=" + ISSUE, TestTokens.get().token(ADMIN_A));

        assertThat(response.status()).isEqualTo(200);
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> items = (List<Map<String, Object>>) response.json().get("items");
        assertThat(items).extracting(item -> item.get("displayName"))
                .as("ranked, then price unknown and availability stale; Drain Masters is inactive")
                .containsExactly("Synthetic Plumbing Co.", "Synthetic Aqua Plumbers",
                        "Synthetic Canal Plumbing", "Synthetic Riverside Plumbing");
        assertThat(items.subList(0, 2)).extracting(item -> Api.map(item.get("score")).get("total"))
                .containsExactly("77.7", "58.7");
        assertThat(items.get(2)).containsEntry("score", null).containsEntry("unknown", List.of("price"));
        assertThat(items.get(3)).containsEntry("score", null).containsEntry("stale", List.of("availability"));
        assertThat(items).allSatisfy(item -> assertThat(item).containsEntry("synthetic", true));
    }

    @Test
    void administratorBDoesNotSeeBuildingAsIssue() {
        // B administers Building B, so the 404 is about the building, not about B administering nothing.
        assertThat(api.get("/contractors?issueId=" + ISSUE, TestTokens.get().token(ADMIN_B)).status())
                .isEqualTo(404);
    }

    @Test
    void everySeededContractorIsSyntheticAndOnlyOneHasTheKeycloakAccount() {
        var jdbc = context.getBean(JdbcClient.class);
        assertThat(jdbc.sql("SELECT COUNT(*) FROM contractors WHERE synthetic = FALSE OR display_name NOT LIKE 'Synthetic %'")
                .query(Long.class).single()).isZero();
        assertThat(jdbc.sql("SELECT id FROM contractors WHERE user_id = :sub").param("sub", CONTRACTOR)
                .query(String.class).list()).containsExactly("0199f2a0-0000-7000-8000-00000000e001");
    }
}
