package pt.isep.bmc.issue.adapters.in.messaging;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;
import pt.isep.bmc.contracts.notification.v1.NotificationRequested;
import pt.isep.bmc.issue.domain.shared.FieldViolation;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * The field kinds no inbound contract has yet, read through
 * {@code NotificationRequested}: a repeated field is an array and a map is an
 * object, as proto3 JSON writes them.
 */
class ProtoPayloadsTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Test
    void readsAMapAsAnObjectAndARepeatedFieldAsAnArray() {
        List<FieldViolation> violations = new ArrayList<>();

        ProtoPayloads.Read<NotificationRequested> read = ProtoPayloads.read(json("""
                {"recipientUserIds": ["u-1", "u-2"], "params": {"issueId": "i-1", "title": "Leak"}}
                """), NotificationRequested.newBuilder(), "data", violations);

        assertThat(violations).isEmpty();
        assertThat(read.read("params")).isTrue();
        assertThat(read.message().getParamsMap()).containsEntry("issueId", "i-1").containsEntry("title", "Leak");
        assertThat(read.message().getRecipientUserIdsList()).containsExactly("u-1", "u-2");
    }

    @Test
    void namesAMapOrARepeatedFieldOfTheWrongKind() {
        List<FieldViolation> violations = new ArrayList<>();

        ProtoPayloads.Read<NotificationRequested> read = ProtoPayloads.read(json("""
                {"recipientUserIds": "u-1", "params": [["issueId", "i-1"]], "templateKey": "issue.opened"}
                """), NotificationRequested.newBuilder(), "data", violations);

        assertThat(violations).containsExactly(
                new FieldViolation("data.recipientUserIds", "invalid_type"),
                new FieldViolation("data.params", "invalid_type"));
        assertThat(read.has("params")).isTrue();
        assertThat(read.read("params")).isFalse();
        assertThat(read.message().getTemplateKey()).isEqualTo("issue.opened");
    }

    private static JsonNode json(String text) {
        return JSON.readTree(text);
    }
}
