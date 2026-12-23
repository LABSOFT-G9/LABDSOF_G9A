package pt.isep.bmc.issue.adapters.in.messaging;

import static org.assertj.core.api.Assertions.assertThat;

import com.google.protobuf.DescriptorProtos.DescriptorProto;
import com.google.protobuf.DescriptorProtos.FieldDescriptorProto;
import com.google.protobuf.DescriptorProtos.FileDescriptorProto;
import com.google.protobuf.Descriptors.Descriptor;
import com.google.protobuf.Descriptors.DescriptorValidationException;
import com.google.protobuf.Descriptors.FileDescriptor;
import com.google.protobuf.Duration;
import com.google.protobuf.DynamicMessage;
import com.google.protobuf.Int32Value;
import com.google.protobuf.Struct;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import pt.isep.bmc.contracts.aitriage.v1.TriageSuggested;
import pt.isep.bmc.contracts.notification.v1.NotificationRequested;
import pt.isep.bmc.issue.domain.shared.FieldViolation;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * The field kinds no inbound contract has yet: a repeated field and a map
 * (through {@code NotificationRequested}), the integer forms proto3 JSON
 * allows (through {@code TriageSuggested}), and well-known types other than
 * {@code Timestamp} (through a message built here).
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

    @ParameterizedTest(name = "issueVersion {0} reads as {1}")
    @CsvSource({"1.0, 1", "1e2, 100", "'\"2.0\"', 2", "'\"3E1\"', 30"})
    void readsTheIntegerFormsProto3JsonAllows(String value, int expected) {
        List<FieldViolation> violations = new ArrayList<>();

        ProtoPayloads.Read<TriageSuggested> read = ProtoPayloads.read(json("{\"issueVersion\": " + value + "}"),
                TriageSuggested.newBuilder(), "data", violations);

        assertThat(violations).isEmpty();
        assertThat(read.message().getIssueVersion()).isEqualTo(expected);
    }

    @ParameterizedTest(name = "issueVersion {0} is {1}")
    @CsvSource({
            "1.5, invalid_format",
            "'\"1.5\"', invalid_format",
            "3e10, out_of_range",
            "'\"123456789012345678901234\"', out_of_range",
            "1e999, out_of_range",
            "'\"1e9999\"', invalid_type",
            "'\"twelve\"', invalid_type",
            "true, invalid_type"})
    void namesWhyAnIntegerDoesNotRead(String value, String reason) {
        List<FieldViolation> violations = new ArrayList<>();

        ProtoPayloads.Read<TriageSuggested> read = ProtoPayloads.read(json("{\"issueVersion\": " + value + "}"),
                TriageSuggested.newBuilder(), "data", violations);

        assertThat(violations).containsExactly(new FieldViolation("data.issueVersion", reason));
        assertThat(read.read("issueVersion")).isFalse();
    }

    @Test
    void readsOtherWellKnownTypesInTheirProto3JsonForm() throws Exception {
        Descriptor type = withWellKnownTypes();
        List<FieldViolation> violations = new ArrayList<>();

        ProtoPayloads.Read<DynamicMessage> read = ProtoPayloads.read(json("""
                {"delay": "30s", "attempts": 3, "extra": {"source": "test", "n": 1}}
                """), DynamicMessage.newBuilder(type), "data", violations);

        assertThat(violations).isEmpty();
        DynamicMessage message = read.message();
        assertThat(message.getField(type.findFieldByName("delay")))
                .isEqualTo(Duration.newBuilder().setSeconds(30).build());
        assertThat(message.getField(type.findFieldByName("attempts"))).isEqualTo(Int32Value.of(3));
        assertThat(Struct.parseFrom(((DynamicMessage) message.getField(type.findFieldByName("extra"))).toByteString())
                .getFieldsMap()).containsKeys("source", "n");
    }

    @Test
    void namesAWellKnownTypeThatDoesNotRead() throws DescriptorValidationException {
        Descriptor type = withWellKnownTypes();
        List<FieldViolation> violations = new ArrayList<>();

        ProtoPayloads.Read<DynamicMessage> read = ProtoPayloads.read(json("""
                {"delay": 30, "attempts": "three", "extra": "not an object"}
                """), DynamicMessage.newBuilder(type), "data", violations);

        assertThat(violations).containsExactly(
                new FieldViolation("data.delay", "invalid_type"),
                new FieldViolation("data.attempts", "invalid_format"),
                new FieldViolation("data.extra", "invalid_format"));
        assertThat(read.read("delay")).isFalse();
        assertThat(read.read("attempts")).isFalse();
    }

    /** {@code message Probe { Duration delay = 1; Int32Value attempts = 2; Struct extra = 3; }} */
    private static Descriptor withWellKnownTypes() throws DescriptorValidationException {
        FileDescriptorProto file = FileDescriptorProto.newBuilder()
                .setName("probe.proto")
                .setPackage("test")
                .setSyntax("proto3")
                .addDependency(Duration.getDescriptor().getFile().getName())
                .addDependency(Int32Value.getDescriptor().getFile().getName())
                .addDependency(Struct.getDescriptor().getFile().getName())
                .addMessageType(DescriptorProto.newBuilder()
                        .setName("Probe")
                        .addField(message("delay", 1, ".google.protobuf.Duration"))
                        .addField(message("attempts", 2, ".google.protobuf.Int32Value"))
                        .addField(message("extra", 3, ".google.protobuf.Struct")))
                .build();
        return FileDescriptor.buildFrom(file, new FileDescriptor[] {Duration.getDescriptor().getFile(),
                Int32Value.getDescriptor().getFile(), Struct.getDescriptor().getFile()})
                .findMessageTypeByName("Probe");
    }

    private static FieldDescriptorProto message(String name, int number, String type) {
        return FieldDescriptorProto.newBuilder()
                .setName(name)
                .setNumber(number)
                .setLabel(FieldDescriptorProto.Label.LABEL_OPTIONAL)
                .setType(FieldDescriptorProto.Type.TYPE_MESSAGE)
                .setTypeName(type)
                .build();
    }

    private static JsonNode json(String text) {
        return JSON.readTree(text);
    }
}
