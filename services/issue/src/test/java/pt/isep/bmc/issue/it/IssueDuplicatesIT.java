package pt.isep.bmc.issue.it;

import static org.assertj.core.api.Assertions.assertThat;
import static pt.isep.bmc.issue.support.Fixtures.ADMIN_A;
import static pt.isep.bmc.issue.support.Fixtures.ADMIN_B;
import static pt.isep.bmc.issue.support.Fixtures.AREA_A_GARAGE;
import static pt.isep.bmc.issue.support.Fixtures.AREA_A_HALL;
import static pt.isep.bmc.issue.support.Fixtures.AREA_B_GARAGE;
import static pt.isep.bmc.issue.support.Fixtures.BUILDING_A;
import static pt.isep.bmc.issue.support.Fixtures.BUILDING_B;
import static pt.isep.bmc.issue.support.Fixtures.CONTRACTOR;
import static pt.isep.bmc.issue.support.Fixtures.RESIDENT_A1;
import static pt.isep.bmc.issue.support.Fixtures.RESIDENT_A2;
import static pt.isep.bmc.issue.support.Fixtures.RESIDENT_B1;
import static pt.isep.bmc.issue.support.Fixtures.REVOKED_ADMIN_A;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.Test;
import pt.isep.bmc.issue.support.Api.Response;
import pt.isep.bmc.issue.support.IntegrationTestSupport;

/**
 * US-05 on real MySQL, over REST: possible duplicates within one building and
 * area, for its administrators only, and linking, rejecting and undoing them
 * once per idempotency key and from the versions they saw.
 */
class IssueDuplicatesIT extends IntegrationTestSupport {

    static final String REASON = "Same leak, reported by two neighbours.";

    String submit(String sub, String building, String area, String text) {
        Response response = api.post("/reports", tokens.token(sub), UUID.randomUUID().toString(),
                report(building, area, text));
        assertThat(response.status()).isEqualTo(201);
        return (String) response.json().get("issueId");
    }

    String garage(String sub) {
        return submit(sub, BUILDING_A, AREA_A_GARAGE, TEXT);
    }

    Response review(String sub, String issueId) {
        return api.get("/issues/" + issueId + "/duplicate-candidates", tokens.token(sub));
    }

    @SuppressWarnings("unchecked")
    static List<Map<String, Object>> list(Response response, String field) {
        return (List<Map<String, Object>>) response.json().get(field);
    }

    Response decide(String sub, String key, String issueId, long version, String other, Long otherVersion,
                    String action) {
        Map<String, Object> body = new HashMap<>();
        body.put("otherIssueId", other);
        body.put("otherVersion", otherVersion);
        body.put("action", action);
        body.put("reason", REASON);
        return api.postWithHeaders("/issues/" + issueId + "/associations", tokens.token(sub),
                Map.of("If-Match", "\"" + version + "\"", "Idempotency-Key", key), body);
    }

    Response decide(String issueId, long version, String other, long otherVersion, String action) {
        return decide(ADMIN_A, UUID.randomUUID().toString(), issueId, version, other, otherVersion, action);
    }

    @Test
    void anAdministratorSeesIssuesOfTheSameAreaWithTheReasonsAndTheReports() {
        String issue = garage(RESIDENT_A1);
        String same = submit(RESIDENT_A2, BUILDING_A, AREA_A_GARAGE,
                "Água a pingar do teto da garagem, mesmo por cima do meu carro.");
        submit(RESIDENT_A2, BUILDING_A, AREA_A_HALL, TEXT);
        submit(RESIDENT_B1, BUILDING_B, AREA_B_GARAGE, TEXT);

        Response response = review(ADMIN_A, issue);

        assertThat(response.status()).isEqualTo(200);
        assertThat(response.header("ETag")).isEqualTo("\"1\"");
        assertThat(response.json()).containsEntry("source", "rules")
                .containsEntry("rulesVersion", "duplicate-candidates-v1")
                .containsEntry("windowDays", 14)
                .containsEntry("reports", List.of(TEXT));
        assertThat(list(response, "candidates")).singleElement().satisfies(candidate -> {
            assertThat(candidate).containsEntry("issueId", same).containsEntry("version", 1)
                    .containsEntry("state", "received").containsEntry("hoursApart", 0)
                    .containsEntry("sameCategory", false)
                    .containsEntry("sharedWords", List.of("water", "dripping", "ceiling"));
            assertThat((List<?>) candidate.get("reports")).hasSize(1);
        });
        assertThat(list(response, "associations")).isEmpty();
    }

    @Test
    void closedAndOldIssuesAreNotSuggested() {
        String issue = garage(RESIDENT_A1);
        String old = garage(RESIDENT_A2);
        String cancelled = garage(RESIDENT_A2);
        jdbc.sql("UPDATE issues SET created_at = created_at - INTERVAL 15 DAY WHERE id = :id").param("id", old).update();
        assertThat(api.postWithHeaders("/issues/" + cancelled + "/cancellation", tokens.token(ADMIN_A),
                Map.of("If-Match", "\"1\"", "Idempotency-Key", "cancel-1"), Map.of("reason", "Not a fault.")).status())
                .isEqualTo(200);

        assertThat(list(review(ADMIN_A, issue), "candidates")).isEmpty();
        assertThat(list(review(ADMIN_A, cancelled), "candidates")).isEmpty();
    }

    @Test
    void nobodyElseReadsOrDecides() {
        String issue = garage(RESIDENT_A1);
        String same = garage(RESIDENT_A2);

        assertThat(review(RESIDENT_A1, issue).status()).isEqualTo(403);
        assertThat(decide(RESIDENT_A1, "k", issue, 1, same, 1L, "confirm").status()).isEqualTo(403);
        for (String sub : List.of(RESIDENT_A2, RESIDENT_B1, ADMIN_B, REVOKED_ADMIN_A, CONTRACTOR)) {
            assertThat(review(sub, issue).status()).as(sub).isEqualTo(404);
            assertThat(decide(sub, "k", issue, 1, same, 1L, "confirm").status()).as(sub).isEqualTo(404);
        }
        assertThat(api.get("/issues/" + issue + "/duplicate-candidates", null).status()).isEqualTo(401);
        assertThat(count("association_decisions")).isZero();
    }

    @Test
    void anIssueOfAnotherBuildingCannotBeLinkedAndIsAnsweredLikeAnUnknownOne() {
        String issue = garage(RESIDENT_A1);
        String elsewhere = submit(RESIDENT_B1, BUILDING_B, AREA_B_GARAGE, TEXT);

        Response known = decide(issue, 1, elsewhere, 1, "confirm");
        Response stale = decide(issue, 1, elsewhere, 9, "confirm");
        Response unknown = decide(issue, 1, UUID.randomUUID().toString(), 1, "confirm");

        for (Response response : List.of(known, stale, unknown)) {
            assertThat(response.status()).isEqualTo(404);
            assertThat(response.json().get("code")).isEqualTo("NOT_FOUND");
            assertThat(response.json().get("detail")).isEqualTo(unknown.json().get("detail"));
        }
        assertThat(count("association_decisions")).isZero();
        assertThat(count("idempotency_keys")).isEqualTo(2); // The two reports only.
    }

    @Test
    void aLinkIsConfirmedAndUndoneWithItsAuditAndBothReportsKept() {
        String issue = garage(RESIDENT_A1);
        String same = garage(RESIDENT_A2);
        long events = count("outbox");

        Response confirmed = decide(issue, 1, same, 1, "confirm");

        assertThat(confirmed.status()).isEqualTo(200);
        assertThat(confirmed.header("ETag")).isEqualTo("\"2\"");
        assertThat(confirmed.json()).containsEntry("version", 2).containsEntry("otherVersion", 2)
                .containsEntry("otherIssueId", same).containsEntry("status", "linked");
        for (String[] side : new String[][] {{issue, same}, {same, issue}}) {
            Response review = review(ADMIN_A, side[0]);
            assertThat(list(review, "candidates")).isEmpty();
            assertThat(list(review, "associations")).singleElement().satisfies(link -> assertThat(link)
                    .containsEntry("issueId", side[1]).containsEntry("status", "linked")
                    .containsEntry("version", 2).containsEntry("reason", REASON));
            assertThat(lastEntry(side[0], ADMIN_A)).containsEntry("type", "duplicate_linked")
                    .containsEntry("visibility", "internal").containsEntry("reason", REASON)
                    .containsEntry("relatedIssueId", side[1]);
        }
        // The reporter does not learn that someone else reported it.
        assertThat(lastEntry(issue, RESIDENT_A1)).containsEntry("type", "report_received")
                .containsEntry("relatedIssueId", null);

        assertThat(decide(same, 2, issue, 2, "undo").json()).containsEntry("status", null);

        assertThat(list(review(ADMIN_A, issue), "candidates")).hasSize(1);
        assertThat(lastEntry(issue, ADMIN_A)).containsEntry("type", "duplicate_undone");
        assertThat(count("issue_associations")).isZero();
        assertThat(count("association_decisions")).isEqualTo(2);
        assertThat(count("reports")).isEqualTo(2);
        assertThat(count("issues")).isEqualTo(2);
        assertThat(count("outbox")).isEqualTo(events);
        assertThat(api.get("/issues/" + same, tokens.token(ADMIN_A)).json()).containsEntry("state", "received");
    }

    @SuppressWarnings("unchecked")
    Map<String, Object> lastEntry(String issueId, String sub) {
        List<Map<String, Object>> items = (List<Map<String, Object>>) api.get("/issues/" + issueId + "/history",
                tokens.token(sub)).json().get("items");
        return items.getLast();
    }

    @Test
    void aRepeatedRequestHasOneEffectAndAStaleOrConflictingOneHasNone() {
        String issue = garage(RESIDENT_A1);
        String same = garage(RESIDENT_A2);

        Response first = decide(ADMIN_A, "link-1", issue, 1, same, 1L, "confirm");
        Response again = decide(ADMIN_A, "link-1", issue, 1, same, 1L, "confirm");
        assertThat(again.status()).isEqualTo(200);
        assertThat(again.json()).isEqualTo(first.json());
        assertThat(decide(ADMIN_A, "link-1", issue, 1, same, 1L, "reject").status()).isEqualTo(422);

        Response stale = decide(issue, 1, same, 1, "confirm");
        assertThat(stale.status()).isEqualTo(409);
        assertThat(stale.json()).containsEntry("code", "VERSION_CONFLICT").containsEntry("currentVersion", 2);
        assertThat(decide(issue, 2, same, 1, "undo").json()).containsEntry("code", "VERSION_CONFLICT");
        Response conflicting = decide(issue, 2, same, 2, "reject");
        assertThat(conflicting.status()).isEqualTo(409);
        assertThat(conflicting.json()).containsEntry("code", "ASSOCIATION_CONFLICT")
                .containsEntry("currentStatus", "linked");
        assertThat(count("association_decisions")).isEqualTo(1);
    }

    @Test
    void invalidRequestsNameEveryField() {
        String issue = garage(RESIDENT_A1);

        Response response = api.postWithHeaders("/issues/" + issue + "/associations", tokens.token(ADMIN_A),
                Map.of("If-Match", "\"1\"", "Idempotency-Key", "bad-1"),
                Map.of("otherIssueId", "17", "action", "merge"));

        assertThat(response.status()).isEqualTo(400);
        assertThat(list(response, "errors")).containsExactly(
                Map.of("field", "otherIssueId", "reason", "invalid_format"),
                Map.of("field", "otherVersion", "reason", "required"),
                Map.of("field", "action", "reason", "invalid"),
                Map.of("field", "reason", "reason", "required"));
        assertThat(api.postWithHeaders("/issues/" + issue + "/associations", tokens.token(ADMIN_A),
                Map.of("Idempotency-Key", "bad-2"), Map.of("action", "confirm")).status()).isEqualTo(400);
    }

    /** Two administrators' pages, one per side of the pair: opposite lock orders would deadlock here. */
    @Test
    void ofDecisionsMadeAtOnceFromBothSidesExactlyOneIsStored() throws Exception {
        String issue = garage(RESIDENT_A1);
        String same = garage(RESIDENT_A2);
        CountDownLatch start = new CountDownLatch(1);
        List<Future<Response>> futures = new ArrayList<>();
        try (ExecutorService pool = Executors.newFixedThreadPool(8)) {
            for (int i = 0; i < 8; i++) {
                boolean flipped = i % 2 == 0;
                String action = i % 4 < 2 ? "confirm" : "reject";
                futures.add(pool.submit(() -> {
                    start.await();
                    return flipped ? decide(same, 1, issue, 1, action) : decide(issue, 1, same, 1, action);
                }));
            }
            start.countDown();
            List<Integer> statuses = new ArrayList<>();
            for (Future<Response> future : futures) {
                statuses.add(future.get().status());
            }
            assertThat(statuses).containsOnly(200, 409).containsOnlyOnce(200);
        }
        assertThat(count("association_decisions")).isEqualTo(1);
        assertThat(count("issue_associations")).isEqualTo(1);
    }
}
