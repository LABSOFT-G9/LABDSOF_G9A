package pt.isep.bmc.issue.adapters.in.messaging;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;
import pt.isep.bmc.issue.application.command.RecordTriageSuggestionCommand;
import pt.isep.bmc.issue.domain.issue.IssueId;
import pt.isep.bmc.issue.domain.issue.SuggestionInput;
import pt.isep.bmc.issue.domain.shared.FieldViolation;
import pt.isep.bmc.issue.domain.shared.ValidationException;
import pt.isep.bmc.messaging.CloudEvent;
import tools.jackson.databind.JsonNode;

/**
 * Reads {@code TriageSuggested} from {@code issue.inbox}: the proto3 JSON of
 * {@code bmc.aitriage.v1.TriageSuggested} in the envelope's {@code data}. Only
 * the shape is checked here; {@code RecordTriageSuggestionUseCase} checks the
 * values against the contract.
 *
 * <p>proto3 JSON leaves out a field that has its default value, so a missing
 * {@code needsReview} is {@code false} and a missing string is absent. A
 * message this cannot read is a {@link ValidationException} naming each
 * invalid field and why, never a value.
 */
public final class TriageSuggestions {

    private static final Pattern CORRELATION_ID = Pattern.compile("[A-Za-z0-9._:-]{1,64}");

    private TriageSuggestions() {
    }

    public static RecordTriageSuggestionCommand parse(CloudEvent event) {
        List<FieldViolation> violations = new ArrayList<>();
        Optional<UUID> eventId = uuid(event.id(), "id", violations);
        if (!CORRELATION_ID.matcher(event.correlationId()).matches()) {
            violations.add(new FieldViolation("correlationid", "invalid_format"));
        }
        JsonNode data = event.data();
        Optional<UUID> issueId = text(data, "issueId", violations).flatMap(raw -> uuid(raw, "data.issueId",
                violations));
        Optional<Long> issueVersion = version(data, violations);
        Optional<Boolean> needsReview = flag(data, "needsReview", violations);
        String category = optionalText(data, "category", violations);
        String urgency = optionalText(data, "urgency", violations);
        String rationale = optionalText(data, "rationale", violations);
        String origin = optionalText(data, "origin", violations);
        String modelVersion = optionalText(data, "modelVersion", violations);
        String promptVersion = optionalText(data, "promptVersion", violations);
        String rulesVersion = optionalText(data, "rulesVersion", violations);
        String outputSchemaVersion = optionalText(data, "outputSchemaVersion", violations);
        String failureCode = optionalText(data, "failureCode", violations);
        if (!violations.isEmpty()) {
            throw new ValidationException(violations);
        }
        SuggestionInput suggestion = new SuggestionInput(eventId.orElseThrow(), issueVersion.orElseThrow(),
                category, urgency, rationale, needsReview.orElseThrow(), origin, modelVersion, promptVersion,
                rulesVersion, outputSchemaVersion, failureCode);
        return new RecordTriageSuggestionCommand(new IssueId(issueId.orElseThrow()), suggestion,
                event.correlationId());
    }

    private static Optional<String> text(JsonNode data, String field, List<FieldViolation> violations) {
        String value = optionalText(data, field, violations);
        if (value == null && present(data, field) == null) {
            violations.add(new FieldViolation("data." + field, "required"));
        }
        return Optional.ofNullable(value);
    }

    /** A string field, or {@code null} when proto3 JSON left it out. */
    private static String optionalText(JsonNode data, String field, List<FieldViolation> violations) {
        JsonNode value = present(data, field);
        if (value == null) {
            return null;
        }
        if (!value.isString()) {
            violations.add(new FieldViolation("data." + field, "invalid_type"));
            return null;
        }
        return value.asString();
    }

    /** {@code issueVersion} is an int32: a JSON number, which proto3 JSON parsers also accept as a string. */
    private static Optional<Long> version(JsonNode data, List<FieldViolation> violations) {
        JsonNode value = present(data, "issueVersion");
        if (value == null) {
            violations.add(new FieldViolation("data.issueVersion", "required"));
            return Optional.empty();
        }
        long parsed;
        if (value.isIntegralNumber() && value.canConvertToLong()) {
            parsed = value.longValue();
        } else if (value.isString() && value.asString().matches("[0-9]{1,10}")) {
            parsed = Long.parseLong(value.asString());
        } else {
            violations.add(new FieldViolation("data.issueVersion", "invalid_type"));
            return Optional.empty();
        }
        if (parsed < 1 || parsed > Integer.MAX_VALUE) {
            violations.add(new FieldViolation("data.issueVersion", "out_of_range"));
            return Optional.empty();
        }
        return Optional.of(parsed);
    }

    private static Optional<Boolean> flag(JsonNode data, String field, List<FieldViolation> violations) {
        JsonNode value = present(data, field);
        if (value == null) {
            return Optional.of(false);
        }
        if (!value.isBoolean()) {
            violations.add(new FieldViolation("data." + field, "invalid_type"));
            return Optional.empty();
        }
        return Optional.of(value.booleanValue());
    }

    private static Optional<UUID> uuid(String raw, String path, List<FieldViolation> violations) {
        try {
            UUID parsed = UUID.fromString(raw);
            // UUID.fromString accepts short groups ("1-2-3-4-5"); only the canonical form is an ID.
            if (parsed.toString().equals(raw.toLowerCase())) {
                return Optional.of(parsed);
            }
        } catch (IllegalArgumentException invalid) {
            // reported below
        }
        violations.add(new FieldViolation(path, "invalid_format"));
        return Optional.empty();
    }

    private static JsonNode present(JsonNode data, String field) {
        JsonNode value = data.get(field);
        return value == null || value.isNull() ? null : value;
    }
}
