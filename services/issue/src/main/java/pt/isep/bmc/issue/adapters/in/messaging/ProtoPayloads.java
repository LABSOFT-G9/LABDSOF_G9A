package pt.isep.bmc.issue.adapters.in.messaging;

import com.google.protobuf.Descriptors.Descriptor;
import com.google.protobuf.Descriptors.FieldDescriptor;
import com.google.protobuf.Duration;
import com.google.protobuf.FieldMask;
import com.google.protobuf.InvalidProtocolBufferException;
import com.google.protobuf.Message;
import com.google.protobuf.Timestamp;
import com.google.protobuf.util.JsonFormat;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;
import pt.isep.bmc.issue.domain.shared.FieldViolation;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * Reads an event's {@code data}, the proto3 JSON of a message in
 * {@code contracts/proto}, into the Java type generated from it (EN-02-02,
 * #78), one field at a time, so that a message Issue cannot read names every
 * invalid field and why, never a value.
 *
 * <ul>
 *   <li>Each field must have its JSON kind: a string, a boolean, an object (a
 *       message or a map), an array (a repeated field), a number for an
 *       integer (or the number as a string; {@code 1.0} and {@code 1e2} are
 *       integers too, as proto3 JSON allows), a string for a
 *       {@code Timestamp}, {@code Duration} or {@code FieldMask}. A wrong kind
 *       is {@code invalid_type}. An integer beyond its type is
 *       {@code out_of_range}; a number with a fraction for an integer, or a
 *       value that does not parse (a timestamp, a duration), is
 *       {@code invalid_format}.</li>
 *   <li>The other well-known types ({@code google.protobuf.*}: wrappers such as
 *       {@code Int32Value}, {@code Struct}, {@code Value}, {@code Any}) are
 *       read whole in their proto3 JSON form, and a value that does not parse
 *       is {@code invalid_format}.</li>
 *   <li>A field may be named in lowerCamelCase or by its proto name, as proto3
 *       JSON allows. {@code null} is a field left out.</li>
 *   <li>Fields the contract does not have are ignored, so a producer can add
 *       one without breaking Issue.</li>
 * </ul>
 *
 * <p>proto3 leaves out a field at its default value and keeps no presence for
 * a plain field, so {@link Read#has} says which fields the JSON carried: the
 * caller decides which are required.
 */
final class ProtoPayloads {

    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final JsonFormat.Parser PARSER = JsonFormat.parser().ignoringUnknownFields();
    /**
     * A JSON number written as a string: proto3 JSON accepts it for an integer
     * field. The exponent has at most 3 digits, so a string cannot make the
     * parser expand a number such as {@code 1e999999999}.
     */
    private static final Pattern NUMBER_TEXT = Pattern.compile("-?[0-9]+(\\.[0-9]+)?([eE][+-]?[0-9]{1,3})?");
    /** Well-known types written as a JSON string in proto3 JSON. */
    private static final Set<String> STRING_TYPES = Set.of(Timestamp.getDescriptor().getFullName(),
            Duration.getDescriptor().getFullName(), FieldMask.getDescriptor().getFullName());

    private ProtoPayloads() {
    }

    /**
     * What was read: the message, the fields the JSON carried and those it
     * could not read, as dotted lowerCamelCase paths ({@code window.start}).
     */
    record Read<M extends Message>(M message, Set<String> present, Set<String> invalid) {

        /** The JSON carried the field, readable or not. */
        boolean has(String path) {
            return present.contains(path);
        }

        /** The JSON carried the field and it was read: its value in {@link #message} is the one sent. */
        boolean read(String path) {
            return present.contains(path) && !invalid.contains(path);
        }
    }

    /**
     * Reads {@code data} into {@code builder}, adding a violation under
     * {@code path} for each field it cannot read. {@code data} must be a JSON
     * object; the caller checks that first.
     */
    @SuppressWarnings("unchecked")
    static <M extends Message> Read<M> read(JsonNode data, Message.Builder builder, String path,
                                            List<FieldViolation> violations) {
        Set<String> present = new HashSet<>();
        Set<String> invalid = new HashSet<>();
        merge(data, builder, path, "", present, invalid, violations);
        return new Read<>((M) builder.build(), Set.copyOf(present), Set.copyOf(invalid));
    }

    static Instant instant(Timestamp timestamp) {
        return Instant.ofEpochSecond(timestamp.getSeconds(), timestamp.getNanos());
    }

    private static void merge(JsonNode data, Message.Builder builder, String path, String prefix, Set<String> present,
                              Set<String> invalid, List<FieldViolation> violations) {
        for (FieldDescriptor field : builder.getDescriptorForType().getFields()) {
            String key = data.has(field.getJsonName()) ? field.getJsonName() : field.getName();
            JsonNode value = data.get(key);
            if (value == null || value.isNull()) {
                continue;
            }
            String relative = prefix + field.getJsonName();
            String fieldPath = path + "." + field.getJsonName();
            present.add(relative);
            if (!hasKind(field, value)) {
                invalid.add(relative);
                violations.add(new FieldViolation(fieldPath, "invalid_type"));
            } else if (nested(field)) {
                merge(value, builder.getFieldBuilder(field), fieldPath, relative + ".", present, invalid, violations);
            } else {
                ObjectNode one = JSON.createObjectNode();
                one.set(key, value);
                try {
                    PARSER.merge(JSON.writeValueAsString(one), builder);
                } catch (InvalidProtocolBufferException e) {
                    invalid.add(relative);
                    violations.add(new FieldViolation(fieldPath, integer(field) ? integerFailure(value)
                            : "invalid_format"));
                }
            }
        }
    }

    private static boolean hasKind(FieldDescriptor field, JsonNode value) {
        if (field.isMapField()) {
            // A map is a repeated field in the descriptor, but proto3 JSON writes it as an object.
            return value.isObject();
        }
        if (field.isRepeated()) {
            return value.isArray();
        }
        return switch (field.getJavaType()) {
            case STRING -> value.isString();
            case BOOLEAN -> value.isBoolean();
            case INT, LONG -> value.isNumber() || value.isString() && NUMBER_TEXT.matcher(value.asString()).matches();
            case MESSAGE -> wellKnown(field.getMessageType())
                    ? !STRING_TYPES.contains(field.getMessageType().getFullName()) || value.isString()
                    : value.isObject();
            // No inbound contract has these yet; JsonFormat checks them, and a failure is invalid_format.
            case FLOAT, DOUBLE, BYTE_STRING, ENUM -> true;
        };
    }

    /**
     * Why an integer field whose value has the right kind did not parse: a
     * whole number is beyond the type ({@code 3e10} for an {@code int32}),
     * anything else has a fraction ({@code 1.5}).
     */
    private static String integerFailure(JsonNode value) {
        if (value.isFloatingPointNumber() && !Double.isFinite(value.doubleValue())) {
            return "out_of_range"; // a JSON number beyond a double (1e999) is read as infinity
        }
        BigDecimal number = value.isNumber() ? value.decimalValue() : new BigDecimal(value.asString());
        return number.stripTrailingZeros().scale() <= 0 ? "out_of_range" : "invalid_format";
    }

    private static boolean integer(FieldDescriptor field) {
        return !field.isRepeated() && (field.getJavaType() == FieldDescriptor.JavaType.INT
                || field.getJavaType() == FieldDescriptor.JavaType.LONG);
    }

    private static boolean nested(FieldDescriptor field) {
        return field.getJavaType() == FieldDescriptor.JavaType.MESSAGE && !field.isRepeated()
                && !wellKnown(field.getMessageType());
    }

    /** A {@code google.protobuf} type, which proto3 JSON writes in its own form, not as its fields. */
    private static boolean wellKnown(Descriptor type) {
        return type.getFile().getPackage().equals("google.protobuf");
    }
}
