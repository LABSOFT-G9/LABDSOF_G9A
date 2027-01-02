package pt.isep.bmc.dispatch.it;

import static org.assertj.core.api.Assertions.assertThat;
import static pt.isep.bmc.dispatch.support.Fixtures.*;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import pt.isep.bmc.dispatch.adapters.in.messaging.IssueEvents;
import pt.isep.bmc.dispatch.application.port.in.ApplyIssueClosureUseCase;
import pt.isep.bmc.dispatch.support.Api;
import pt.isep.bmc.dispatch.support.IntegrationTestSupport;
import tools.jackson.databind.json.JsonMapper;

/** US-11 over HTTP and MySQL: the optional cost, its history, who sees it and concurrent saves. */
@ExtendWith(OutputCaptureExtension.class)
class CostIT extends IntegrationTestSupport {

    @Autowired
    ApplyIssueClosureUseCase closures;

    private String bookedIntervention() {
        String interventionId = agreedIntervention();
        runBookingWorker();
        return interventionId;
    }

    private static Map<String, Object> cost(String amount, String reason) {
        Map<String, Object> body = new HashMap<>();
        body.put("amount", amount);
        body.put("currency", "EUR");
        body.put("source", "Invoice 12");
        body.put("reason", reason);
        return body;
    }

    private Api.Response put(String sub, String id, long version, String key, Map<String, Object> body) {
        return api.send("PUT", "/interventions/" + id + "/cost", tokens.token(sub),
                Map.of("If-Match", "\"" + version + "\"", "Idempotency-Key", key), body);
    }

    private Api.Response put(String sub, String id, long version, Map<String, Object> body) {
        return put(sub, id, version, UUID.randomUUID().toString(), body);
    }

    private Map<String, Object> view(String sub, String id) {
        return api.get("/interventions/" + id, tokens.token(sub)).json();
    }

    private void complete(String id, long version) {
        assertThat(command(CONTRACTOR, "/interventions/" + id + "/completion", version, UUID.randomUUID().toString(),
                Map.of("summary", "Replaced the cracked pipe joint.", "performedAt", "2026-11-26T10:30:00Z"))
                .status()).isEqualTo(200);
    }

    private void issueResolved(String id) {
        String issueId = (String) view(ADMIN_A, id).get("issueId");
        long version = jdbc.sql("SELECT MAX(projected_issue_version) FROM interventions WHERE issue_id = :id")
                .param("id", issueId).query(Long.class).single() + 1;
        closures.apply(IssueEvents.closure(IssueEvents.ISSUE_RESOLVED,
                JsonMapper.builder().build().readTree("{\"issueId\":\"" + issueId + "\"}"), version, "c-issue"));
    }

    @Test
    void aProposalIsConfirmedAndTheContractorSeesItWithoutTheReason() {
        String id = bookedIntervention();
        long events = count("outbox");

        Api.Response proposed = put(CONTRACTOR, id, 4, cost("123.45", "ignored"));
        assertThat(proposed.status()).isEqualTo(200);
        assertThat(proposed.header("ETag")).isEqualTo("\"5\"");
        assertThat(proposed.json())
                .isEqualTo(Map.of("interventionId", id, "version", 5, "number", 1, "action", "proposed"));
        assertThat(put(ADMIN_A, id, 5, cost("0.00", "Covered by the guarantee.")).json())
                .containsEntry("action", "corrected");

        Map<String, Object> administrator = view(ADMIN_A, id);
        assertThat(administrator).containsEntry("state", "booked").containsEntry("version", 6);
        assertThat(Api.map(administrator.get("cost"))).containsEntry("amount", "0.00").containsEntry("currency", "EUR")
                .containsEntry("source", "Invoice 12").containsEntry("action", "corrected")
                .containsEntry("reason", "Covered by the guarantee.");
        assertThat(Api.list(administrator.get("costs"))).hasSize(2).first().satisfies(first -> assertThat(Api.map(first))
                .containsEntry("amount", "123.45").containsEntry("action", "proposed").containsEntry("reason", null));
        Map<String, Object> contractor = view(CONTRACTOR, id);
        assertThat(Api.map(contractor.get("cost"))).containsEntry("amount", "0.00").containsEntry("reason", null);
        assertThat(contractor.toString()).doesNotContain("guarantee");
        assertThat(jdbc.sql("SELECT recorded_by FROM intervention_costs ORDER BY number").query(String.class).list())
                .containsExactly(CONTRACTOR, ADMIN_A);
        assertThat(count("outbox")).as("no event carries a cost").isEqualTo(events);
    }

    @Test
    void anUnknownCostBlocksNothingAndCanBeRecordedAfterTheClosure() {
        String id = bookedIntervention();
        complete(id, 4);
        issueResolved(id);

        Map<String, Object> closed = view(ADMIN_A, id);
        assertThat(closed).containsEntry("state", "closed").containsEntry("cost", null).containsEntry("costs", List.of());

        assertThat(put(ADMIN_A, id, 6, cost("80.00", "The invoice came later.")).status()).isEqualTo(200);
        assertThat(view(ADMIN_A, id)).containsEntry("state", "closed").containsEntry("version", 7);
    }

    @Test
    void onlyTheContractorOfTheWorkAndItsAdministratorsReachTheCost() {
        String id = bookedIntervention();
        put(CONTRACTOR, id, 4, cost("123.45", null));
        for (String sub : List.of(RESIDENT_A1, ADMIN_B, UUID.randomUUID().toString())) {
            assertThat(put(sub, id, 5, cost("1.00", "x")).status()).as(sub).isEqualTo(404);
            assertThat(api.get("/interventions/" + id, tokens.token(sub)).status()).as(sub).isEqualTo(404);
        }
        put(ADMIN_A, id, 5, cost("123.45", "Checked."));
        assertThat(put(CONTRACTOR, id, 6, cost("500.00", null))).satisfies(refused -> {
            assertThat(refused.status()).isEqualTo(422);
            assertThat(refused.json()).containsEntry("code", "COST_ALREADY_CONFIRMED");
        });
        assertThat(Api.map(view(ADMIN_A, id).get("cost"))).containsEntry("amount", "123.45");
    }

    @Test
    void anInvalidCostSavesNothing() {
        String id = bookedIntervention();
        Map<String, Object> dollars = cost("-5.00", null);
        dollars.put("currency", "USD");
        dollars.put("source", " ");

        Api.Response refused = put(ADMIN_A, id, 4, dollars);

        assertThat(refused.status()).isEqualTo(400);
        assertThat(refused.json().get("errors")).asList().extracting(e -> Api.map(e).get("field") + ":"
                        + Api.map(e).get("reason"))
                .containsExactlyInAnyOrder("amount:negative", "currency:unsupported", "source:required",
                        "reason:required");
        assertThat(count("intervention_costs")).isZero();
        assertThat(view(ADMIN_A, id)).containsEntry("version", 4);
        assertThat(put(ADMIN_A, sentIntervention(), 2, cost("5.00", "Early.")).json())
                .containsEntry("code", "INVALID_TRANSITION").containsEntry("currentState", "sent");
    }

    @Test
    void aRepeatedSaveAddsNothingAndAStaleOneIsRefused() {
        String id = bookedIntervention();
        String key = UUID.randomUUID().toString();
        Api.Response first = put(CONTRACTOR, id, 4, key, cost("10.00", null));
        Api.Response again = put(CONTRACTOR, id, 4, key, cost("10.00", null));

        assertThat(again.json()).isEqualTo(first.json());
        assertThat(count("intervention_costs")).isEqualTo(1);
        assertThat(put(ADMIN_A, id, 4, cost("12.00", "Stale.")).json()).containsEntry("code", "VERSION_CONFLICT")
                .containsEntry("currentVersion", 5);
        assertThat(Api.map(view(ADMIN_A, id).get("cost"))).containsEntry("amount", "10.00");
    }

    @Test
    void oneOfTwoConcurrentSavesWins() throws Exception {
        String id = bookedIntervention();
        List<Callable<Integer>> saves = List.of(
                () -> put(CONTRACTOR, id, 4, cost("10.00", null)).status(),
                () -> put(ADMIN_A, id, 4, cost("20.00", "By phone.")).status());
        try (var pool = Executors.newFixedThreadPool(2)) {
            List<Integer> statuses = pool.invokeAll(saves).stream().map(f -> f.resultNow()).toList();
            assertThat(statuses).containsExactlyInAnyOrder(200, 409);
        }
        assertThat(count("intervention_costs")).isEqualTo(1);
        assertThat(view(ADMIN_A, id)).containsEntry("version", 5);
    }

    @Test
    void theSourceAndTheReasonNeverReachTheLogs(CapturedOutput output) {
        String id = bookedIntervention();
        Map<String, Object> body = cost("731.19", "PrivateMarker reason");
        body.put("source", "PrivateMarker source");
        assertThat(put(ADMIN_A, id, 4, body).status()).isEqualTo(200);
        put(ADMIN_A, id, 4, body);                                                                    // 409
        body.put("source", "PrivateMarker" + "x".repeat(200));
        put(ADMIN_A, id, 5, body);                                                                    // 400

        assertThat(output.getAll()).doesNotContain("PrivateMarker", "731.19");
    }
}
