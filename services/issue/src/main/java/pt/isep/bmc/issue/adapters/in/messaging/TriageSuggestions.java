package pt.isep.bmc.issue.adapters.in.messaging;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;
import pt.isep.bmc.contracts.aitriage.v1.TriageSuggested;
import pt.isep.bmc.issue.application.command.RecordTriageSuggestionCommand;
import pt.isep.bmc.issue.domain.issue.IssueId;
import pt.isep.bmc.issue.domain.issue.SuggestionInput;
import pt.isep.bmc.issue.domain.shared.FieldViolation;
import pt.isep.bmc.issue.domain.shared.ValidationException;
import pt.isep.bmc.messaging.CloudEvent;
import tools.jackson.databind.JsonNode;

/**
 * Reads {@code TriageSuggested} from {@code issue.inbox}: the proto3 JSON of
 * {@code bmc.aitriage.v1.TriageSuggested} in the envelope's {@code data}, read
 * into the type generated from it ({@link ProtoPayloads}). Only the shape is
 * checked here; {@code RecordTriageSuggestionUseCase} checks the values
 * against the contract.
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
        if (data == null || !data.isObject()) {
            violations.add(new FieldViolation("data", data == null || data.isNull() ? "required" : "invalid_type"));
            throw new ValidationException(violations);
        }
        ProtoPayloads.Read<TriageSuggested> read = ProtoPayloads.read(data, TriageSuggested.newBuilder(), "data",
                violations);
        TriageSuggested message = read.message();
        Optional<UUID> issueId = Optional.empty();
        if (!read.has("issueId")) {
            violations.add(new FieldViolation("data.issueId", "required"));
        } else if (read.read("issueId")) {
            issueId = uuid(message.getIssueId(), "data.issueId", violations);
        }
        if (!read.has("issueVersion")) {
            violations.add(new FieldViolation("data.issueVersion", "required"));
        } else if (read.read("issueVersion") && message.getIssueVersion() < 1) {
            violations.add(new FieldViolation("data.issueVersion", "out_of_range"));
        }
        if (!violations.isEmpty()) {
            throw new ValidationException(violations);
        }
        SuggestionInput suggestion = new SuggestionInput(eventId.orElseThrow(), message.getIssueVersion(),
                text(read, "category", message.getCategory()), text(read, "urgency", message.getUrgency()),
                text(read, "rationale", message.getRationale()), message.getNeedsReview(),
                text(read, "origin", message.getOrigin()),
                message.hasModelVersion() ? message.getModelVersion() : null,
                message.hasPromptVersion() ? message.getPromptVersion() : null,
                message.hasRulesVersion() ? message.getRulesVersion() : null,
                message.hasOutputSchemaVersion() ? message.getOutputSchemaVersion() : null,
                message.hasFailureCode() ? message.getFailureCode() : null);
        return new RecordTriageSuggestionCommand(new IssueId(issueId.orElseThrow()), suggestion,
                event.correlationId());
    }

    /** A plain proto3 string, or {@code null} when the JSON left it out. */
    private static String text(ProtoPayloads.Read<TriageSuggested> read, String field, String value) {
        return read.has(field) ? value : null;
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
}
