package pt.isep.bmc.issue.adapters.in.messaging;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import pt.isep.bmc.issue.application.command.RecordTriageSuggestionCommand;
import pt.isep.bmc.issue.domain.shared.FieldViolation;
import pt.isep.bmc.issue.domain.shared.ValidationException;
import pt.isep.bmc.messaging.CloudEvent;
import tools.jackson.databind.json.JsonMapper;

/**
 * EN-02-02: reading {@code TriageSuggested} as the AI service publishes it, the
 * proto3 JSON of {@code bmc.aitriage.v1.TriageSuggested}, in which a field with
 * its default value is left out.
 */
class TriageSuggestionsTest {

    static final JsonMapper JSON = JsonMapper.builder().build();
    static final String EVENT = "0199f2a0-0000-7000-8000-0000000a0001";
    static final String ISSUE = "0199f2a0-0000-7000-8000-0000000e1001";
    static final String RATIONALE = "Water from the ceiling light: plumbing above, high.";

    static CloudEvent event(String id, String correlationId, String data) {
        return new CloudEvent(id, "TriageSuggested", "ai-triage", ISSUE, Instant.parse("2026-11-30T10:00:00Z"), 1, 1,
                "0199f2a0-0000-7000-8000-00000000b001", correlationId, null, JSON.readTree(data));
    }

    static CloudEvent event(String data) {
        return event(EVENT, "corr-ai-1", data);
    }

    static List<FieldViolation> violations(CloudEvent event) {
        return catchThrowableOfType(ValidationException.class, () -> TriageSuggestions.parse(event)).violations();
    }

    @Test
    void readsAnAiSuggestionWithEveryField() {
        RecordTriageSuggestionCommand command = TriageSuggestions.parse(event("""
                {"issueId": "%s", "issueVersion": 1, "category": "plumbing", "urgency": "high",
                 "rationale": "%s", "needsReview": true, "origin": "ai", "modelVersion": "model-x-1",
                 "promptVersion": "triage-v1", "outputSchemaVersion": "triage-output-v1"}
                """.formatted(ISSUE, RATIONALE)));

        assertThat(command.issueId().value()).isEqualTo(UUID.fromString(ISSUE));
        assertThat(command.correlationId()).isEqualTo("corr-ai-1");
        var suggestion = command.suggestion();
        assertThat(suggestion.eventId()).isEqualTo(UUID.fromString(EVENT));
        assertThat(suggestion.sourceVersion()).isEqualTo(1);
        assertThat(suggestion.category()).isEqualTo("plumbing");
        assertThat(suggestion.urgency()).isEqualTo("high");
        assertThat(suggestion.rationale()).isEqualTo(RATIONALE);
        assertThat(suggestion.needsReview()).isTrue();
        assertThat(suggestion.origin()).isEqualTo("ai");
        assertThat(suggestion.modelVersion()).isEqualTo("model-x-1");
        assertThat(suggestion.promptVersion()).isEqualTo("triage-v1");
        assertThat(suggestion.rulesVersion()).isNull();
        assertThat(suggestion.outputSchemaVersion()).isEqualTo("triage-output-v1");
        assertThat(suggestion.failureCode()).isNull();
    }

    @Test
    void fieldsProto3LeftOutAreTheirDefaults() {
        var suggestion = TriageSuggestions.parse(event("""
                {"issueId": "%s", "issueVersion": "4", "origin": "fallback", "failureCode": "provider_timeout",
                 "rulesVersion": null}
                """.formatted(ISSUE))).suggestion();

        // An int32 may also come as a string; needsReview false is left out; null is absent.
        assertThat(suggestion.sourceVersion()).isEqualTo(4);
        assertThat(suggestion.needsReview()).isFalse();
        assertThat(suggestion.category()).isNull();
        assertThat(suggestion.rulesVersion()).isNull();
        assertThat(suggestion.failureCode()).isEqualTo("provider_timeout");
    }

    @Test
    void everyInvalidFieldIsNamedWithoutItsValue() {
        List<FieldViolation> violations = violations(event("not-a-uuid", "corr with spaces", """
                {"issueId": "1-2-3-4-5", "issueVersion": 0, "category": 7, "needsReview": "yes",
                 "rationale": ["%s"]}
                """.formatted(RATIONALE)));

        assertThat(violations).containsExactlyInAnyOrder(
                new FieldViolation("id", "invalid_format"),
                new FieldViolation("correlationid", "invalid_format"),
                new FieldViolation("data.issueId", "invalid_format"),
                new FieldViolation("data.issueVersion", "out_of_range"),
                new FieldViolation("data.category", "invalid_type"),
                new FieldViolation("data.needsReview", "invalid_type"),
                new FieldViolation("data.rationale", "invalid_type"));
        assertThat(violations.toString()).doesNotContain(RATIONALE);
    }

    @Test
    void theIssueAndItsVersionAreRequired() {
        assertThat(violations(event("{}"))).containsExactlyInAnyOrder(
                new FieldViolation("data.issueId", "required"),
                new FieldViolation("data.issueVersion", "required"));
        assertThat(violations(event("{\"issueId\": \"%s\", \"issueVersion\": 1.5}".formatted(ISSUE))))
                .containsExactly(new FieldViolation("data.issueVersion", "invalid_format"));
    }

    @Test
    void readsTheProtoFieldNamesTooAsProto3JsonAllows() {
        var suggestion = TriageSuggestions.parse(event("""
                {"issue_id": "%s", "issue_version": 2, "needs_review": true, "origin": "rules",
                 "rules_version": "rules-v1"}
                """.formatted(ISSUE))).suggestion();

        assertThat(suggestion.sourceVersion()).isEqualTo(2);
        assertThat(suggestion.needsReview()).isTrue();
        assertThat(suggestion.rulesVersion()).isEqualTo("rules-v1");
    }

    @Test
    void aVersionBeyondInt32IsOutOfRangeAndDataMustBeAnObject() {
        assertThat(violations(event("{\"issueId\": \"%s\", \"issueVersion\": 30000000000}".formatted(ISSUE))))
                .containsExactly(new FieldViolation("data.issueVersion", "out_of_range"));
        assertThat(violations(event("[]"))).containsExactly(new FieldViolation("data", "invalid_type"));
    }
}
