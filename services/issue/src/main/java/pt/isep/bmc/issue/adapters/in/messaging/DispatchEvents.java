package pt.isep.bmc.issue.adapters.in.messaging;

import com.google.protobuf.Timestamp;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import pt.isep.bmc.contracts.dispatch.v1.BookingConfirmed;
import pt.isep.bmc.contracts.dispatch.v1.BookingStateChanged;
import pt.isep.bmc.contracts.dispatch.v1.CompletionReported;
import pt.isep.bmc.contracts.dispatch.v1.ContractorResponded;
import pt.isep.bmc.contracts.dispatch.v1.InterventionApproved;
import pt.isep.bmc.contracts.dispatch.v1.InterventionCancellationPending;
import pt.isep.bmc.contracts.dispatch.v1.InterventionCancelled;
import pt.isep.bmc.contracts.dispatch.v1.InterventionDeclined;
import pt.isep.bmc.contracts.dispatch.v1.InterventionStarted;
import pt.isep.bmc.contracts.dispatch.v1.InterventionTermsChanged;
import pt.isep.bmc.contracts.dispatch.v1.ReworkRequested;
import pt.isep.bmc.contracts.dispatch.v1.TimeWindow;
import pt.isep.bmc.issue.application.command.ApplyDispatchEventCommand;
import pt.isep.bmc.issue.domain.building.BuildingId;
import pt.isep.bmc.issue.domain.dispatch.DispatchEvent;
import pt.isep.bmc.issue.domain.dispatch.DispatchEventType;
import pt.isep.bmc.issue.domain.dispatch.InterventionState;
import pt.isep.bmc.issue.domain.dispatch.VisitWindow;
import pt.isep.bmc.issue.domain.issue.IssueId;
import pt.isep.bmc.issue.domain.shared.FieldViolation;
import pt.isep.bmc.issue.domain.shared.ValidationException;
import tools.jackson.databind.JsonNode;

/**
 * Reads one Dispatch event from {@code issue.inbox}: the CloudEvents envelope
 * as Dispatch's outbox writes it (technical design 4.4), with the intervention
 * as {@code subject} and its version as {@code aggregateversion}.
 *
 * <p>{@code data} is read into the Java type generated from Dispatch's
 * contract for the event ({@code contracts/proto/bmc/dispatch/v1}, through
 * {@link ProtoPayloads}), so each of its fields must have the kind the
 * contract gives it, even one Issue does not use.
 *
 * <p>A message this cannot read is a {@link ValidationException} naming each
 * invalid field and why, never a value. {@link DispatchEventHandler} rejects
 * it to the dead-letter queue without retry: retrying cannot fix it. Fields it
 * does not know are ignored, so Dispatch can add one without breaking Issue.
 */
public final class DispatchEvents {

    /** The only {@code schemaversion} Issue reads; another major version is refused, not guessed. */
    static final int SCHEMA_VERSION = 1;

    private static final Pattern EVENT_ID = Pattern.compile("[A-Za-z0-9._:-]{1,64}");
    private static final Pattern CODE = Pattern.compile("[a-z][a-z0-9_]{0,39}");
    private static final Set<String> DECISIONS = Set.of("accept", "counterpropose");
    private static final Set<String> BOOKING_STATES =
            Set.of("requested", "uncertain", "rejected", "failed", "discrepancy", "cancelled");
    private static final int MAX_USER_ID = 255;

    private DispatchEvents() {
    }

    public static ApplyDispatchEventCommand parse(JsonNode envelope) {
        if (envelope == null || !envelope.isObject()) {
            throw ValidationException.of("envelope", "invalid_type");
        }
        List<FieldViolation> violations = new ArrayList<>();
        Optional<Long> schema = number(envelope, "schemaversion", violations);
        if (schema.isPresent() && schema.get() != SCHEMA_VERSION) {
            violations.add(new FieldViolation("schemaversion", "unsupported_version"));
        }
        Optional<String> eventId = text(envelope, "id", violations).filter(id -> matches(id, EVENT_ID, "id",
                violations));
        Optional<DispatchEventType> type = text(envelope, "type", violations)
                .flatMap(raw -> known(DispatchEventType.fromValue(raw), "type", violations));
        Optional<UUID> interventionId = uuid(envelope, "subject", violations);
        Optional<Instant> occurredAt = instant(envelope, "time", "time", violations);
        Optional<Long> version = number(envelope, "aggregateversion", violations)
                .filter(v -> positive(v, "aggregateversion", violations));
        Optional<UUID> buildingId = uuid(envelope, "buildingid", violations);
        // The same form as the X-Correlation-Id the REST side keeps: it goes into the outbox as ASCII, up to 64.
        Optional<String> correlationId = text(envelope, "correlationid", violations)
                .filter(id -> matches(id, EVENT_ID, "correlationid", violations));

        JsonNode data = envelope.get("data");
        if (data == null || !data.isObject()) {
            violations.add(new FieldViolation("data", data == null || data.isNull() ? "required" : "invalid_type"));
            throw new ValidationException(violations);
        }
        // An unknown type has no contract to read data with; it is already refused above.
        Payload payload = type.map(t -> payload(t, data, violations)).orElse(Payload.NONE);
        if (!violations.isEmpty()) {
            throw new ValidationException(violations);
        }
        DispatchEvent event = new DispatchEvent(eventId.orElseThrow(), type.orElseThrow(),
                interventionId.orElseThrow(), version.orElseThrow(), new BuildingId(buildingId.orElseThrow()),
                new IssueId(payload.issueId().orElseThrow()), payload.interventionState().orElseThrow(),
                occurredAt.orElseThrow(), payload.code(), payload.window(), payload.manual(),
                payload.contractorUserId());
        return new ApplyDispatchEventCommand(event, correlationId.orElseThrow());
    }

    /** What Issue takes from an event's {@code data}; empty where the message could not be read. */
    private record Payload(Optional<UUID> issueId, Optional<InterventionState> interventionState,
                           Optional<String> code, Optional<VisitWindow> window, boolean manual,
                           Optional<String> contractorUserId) {

        static final Payload NONE = new Payload(Optional.empty(), Optional.empty(), Optional.empty(),
                Optional.empty(), false, Optional.empty());

        Payload withCode(Optional<String> newCode) {
            return new Payload(issueId, interventionState, newCode, window, manual, contractorUserId);
        }

        Payload withBooking(Optional<VisitWindow> newWindow, boolean isManual) {
            return new Payload(issueId, interventionState, code, newWindow, isManual, contractorUserId);
        }

        Payload withContractor(Optional<String> contractor) {
            return new Payload(issueId, interventionState, code, window, manual, contractor);
        }
    }

    /**
     * Reads {@code data} into the type generated from Dispatch's contract for
     * this event ({@code contracts/proto/bmc/dispatch/v1}) and checks what
     * Issue needs from it.
     */
    private static Payload payload(DispatchEventType type, JsonNode data, List<FieldViolation> violations) {
        return switch (type) {
            case INTERVENTION_APPROVED -> {
                ProtoPayloads.Read<InterventionApproved> read =
                        ProtoPayloads.read(data, InterventionApproved.newBuilder(), "data", violations);
                InterventionApproved m = read.message();
                yield common(read, m.getIssueId(), m.getInterventionState(), violations).withContractor(
                        userId(read, m.getContractorUserId(), true, violations));
            }
            case INTERVENTION_TERMS_CHANGED -> {
                ProtoPayloads.Read<InterventionTermsChanged> read =
                        ProtoPayloads.read(data, InterventionTermsChanged.newBuilder(), "data", violations);
                InterventionTermsChanged m = read.message();
                yield common(read, m.getIssueId(), m.getInterventionState(), violations).withContractor(
                        userId(read, m.getContractorUserId(), false, violations));
            }
            case CONTRACTOR_RESPONDED -> {
                ProtoPayloads.Read<ContractorResponded> read =
                        ProtoPayloads.read(data, ContractorResponded.newBuilder(), "data", violations);
                ContractorResponded m = read.message();
                yield common(read, m.getIssueId(), m.getInterventionState(), violations).withCode(
                        text(read, "decision", m.getDecision(), violations)
                                .filter(d -> oneOf(d, DECISIONS, "data.decision", violations)));
            }
            case INTERVENTION_DECLINED -> {
                ProtoPayloads.Read<InterventionDeclined> read =
                        ProtoPayloads.read(data, InterventionDeclined.newBuilder(), "data", violations);
                InterventionDeclined m = read.message();
                yield common(read, m.getIssueId(), m.getInterventionState(), violations)
                        .withCode(reasonCode(read, m.getReasonCode(), violations));
            }
            case INTERVENTION_CANCELLATION_PENDING -> {
                ProtoPayloads.Read<InterventionCancellationPending> read =
                        ProtoPayloads.read(data, InterventionCancellationPending.newBuilder(), "data", violations);
                InterventionCancellationPending m = read.message();
                yield common(read, m.getIssueId(), m.getInterventionState(), violations)
                        .withCode(reasonCode(read, m.getReasonCode(), violations));
            }
            case INTERVENTION_CANCELLED -> {
                ProtoPayloads.Read<InterventionCancelled> read =
                        ProtoPayloads.read(data, InterventionCancelled.newBuilder(), "data", violations);
                InterventionCancelled m = read.message();
                yield common(read, m.getIssueId(), m.getInterventionState(), violations)
                        .withCode(reasonCode(read, m.getReasonCode(), violations));
            }
            case BOOKING_STATE_CHANGED -> {
                ProtoPayloads.Read<BookingStateChanged> read =
                        ProtoPayloads.read(data, BookingStateChanged.newBuilder(), "data", violations);
                BookingStateChanged m = read.message();
                yield common(read, m.getIssueId(), m.getInterventionState(), violations).withCode(
                        text(read, "bookingState", m.getBookingState(), violations)
                                .filter(s -> oneOf(s, BOOKING_STATES, "data.bookingState", violations)));
            }
            case BOOKING_CONFIRMED -> {
                ProtoPayloads.Read<BookingConfirmed> read =
                        ProtoPayloads.read(data, BookingConfirmed.newBuilder(), "data", violations);
                BookingConfirmed m = read.message();
                Optional<String> source = text(read, "source", m.getSource(), violations)
                        .filter(s -> oneOf(s, Set.of("calendar", "manual"), "data.source", violations));
                yield common(read, m.getIssueId(), m.getInterventionState(), violations)
                        .withBooking(window(read, m.getWindow(), violations), source.filter("manual"::equals)
                                .isPresent());
            }
            case INTERVENTION_STARTED -> {
                ProtoPayloads.Read<InterventionStarted> read =
                        ProtoPayloads.read(data, InterventionStarted.newBuilder(), "data", violations);
                yield common(read, read.message().getIssueId(), read.message().getInterventionState(), violations);
            }
            case COMPLETION_REPORTED -> {
                ProtoPayloads.Read<CompletionReported> read =
                        ProtoPayloads.read(data, CompletionReported.newBuilder(), "data", violations);
                yield common(read, read.message().getIssueId(), read.message().getInterventionState(), violations);
            }
            case REWORK_REQUESTED -> {
                ProtoPayloads.Read<ReworkRequested> read =
                        ProtoPayloads.read(data, ReworkRequested.newBuilder(), "data", violations);
                yield common(read, read.message().getIssueId(), read.message().getInterventionState(), violations);
            }
        };
    }

    /** Every Dispatch event names the issue and the intervention's state after it. */
    private static Payload common(ProtoPayloads.Read<?> read, String issueId, String interventionState,
                                  List<FieldViolation> violations) {
        Optional<UUID> issue = text(read, "issueId", issueId, violations)
                .flatMap(raw -> uuid(raw, "data.issueId", violations));
        Optional<InterventionState> state = text(read, "interventionState", interventionState, violations)
                .flatMap(raw -> known(InterventionState.fromValue(raw), "data.interventionState", violations));
        return new Payload(issue, state, Optional.empty(), Optional.empty(), false, Optional.empty());
    }

    private static Optional<String> reasonCode(ProtoPayloads.Read<?> read, String value,
                                               List<FieldViolation> violations) {
        return text(read, "reasonCode", value, violations).filter(c -> matches(c, CODE, "data.reasonCode",
                violations));
    }

    private static Optional<String> userId(ProtoPayloads.Read<?> read, String value, boolean required,
                                           List<FieldViolation> violations) {
        if (!required && !read.has("contractorUserId")) {
            return Optional.empty();
        }
        return text(read, "contractorUserId", value, violations).filter(user -> {
            if (user.isBlank() || user.length() > MAX_USER_ID) {
                violations.add(new FieldViolation("data.contractorUserId", "invalid_format"));
                return false;
            }
            return true;
        });
    }

    private static Optional<VisitWindow> window(ProtoPayloads.Read<?> read, TimeWindow window,
                                                List<FieldViolation> violations) {
        if (!read.has("window")) {
            violations.add(new FieldViolation("data.window", "required"));
            return Optional.empty();
        }
        if (!read.read("window")) {
            return Optional.empty();
        }
        Optional<Instant> start = instant(read, "window.start", window.getStart(), violations);
        Optional<Instant> end = instant(read, "window.end", window.getEnd(), violations);
        if (start.isEmpty() || end.isEmpty()) {
            return Optional.empty();
        }
        if (!end.get().isAfter(start.get())) {
            violations.add(new FieldViolation("data.window.end", "not_after_start"));
            return Optional.empty();
        }
        return Optional.of(new VisitWindow(start.get(), end.get()));
    }

    /** A field of {@code data} that must be there: missing is {@code required}; unreadable was already named. */
    private static Optional<String> text(ProtoPayloads.Read<?> read, String field, String value,
                                         List<FieldViolation> violations) {
        if (!read.has(field)) {
            violations.add(new FieldViolation("data." + field, "required"));
            return Optional.empty();
        }
        return read.read(field) ? Optional.of(value) : Optional.empty();
    }

    private static Optional<Instant> instant(ProtoPayloads.Read<?> read, String field, Timestamp value,
                                             List<FieldViolation> violations) {
        if (!read.has(field)) {
            violations.add(new FieldViolation("data." + field, "required"));
            return Optional.empty();
        }
        return read.read(field) ? Optional.of(ProtoPayloads.instant(value)) : Optional.empty();
    }

    private static Optional<String> text(JsonNode node, String field, List<FieldViolation> violations) {
        return text(node, field, field, violations);
    }

    private static Optional<String> text(JsonNode node, String field, String path, List<FieldViolation> violations) {
        JsonNode value = node.get(field);
        if (value == null || value.isNull()) {
            violations.add(new FieldViolation(path, "required"));
            return Optional.empty();
        }
        if (!value.isString()) {
            violations.add(new FieldViolation(path, "invalid_type"));
            return Optional.empty();
        }
        return Optional.of(value.asString());
    }

    private static Optional<Long> number(JsonNode node, String field, List<FieldViolation> violations) {
        JsonNode value = node.get(field);
        if (value == null || value.isNull()) {
            violations.add(new FieldViolation(field, "required"));
            return Optional.empty();
        }
        if (!value.isIntegralNumber() || !value.canConvertToLong()) {
            violations.add(new FieldViolation(field, "invalid_type"));
            return Optional.empty();
        }
        return Optional.of(value.longValue());
    }

    private static Optional<UUID> uuid(JsonNode node, String field, List<FieldViolation> violations) {
        return uuid(node, field, field, violations);
    }

    private static Optional<UUID> uuid(JsonNode node, String field, String path, List<FieldViolation> violations) {
        return text(node, field, path, violations).flatMap(raw -> uuid(raw, path, violations));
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

    private static Optional<Instant> instant(JsonNode node, String field, String path,
                                             List<FieldViolation> violations) {
        return text(node, field, path, violations).flatMap(raw -> {
            try {
                return Optional.of(Instant.parse(raw));
            } catch (DateTimeParseException invalid) {
                violations.add(new FieldViolation(path, "invalid_format"));
                return Optional.empty();
            }
        });
    }

    private static <T> Optional<T> known(Optional<T> value, String path, List<FieldViolation> violations) {
        if (value.isEmpty()) {
            violations.add(new FieldViolation(path, "unknown_value"));
        }
        return value;
    }

    private static boolean matches(String value, Pattern pattern, String path, List<FieldViolation> violations) {
        if (pattern.matcher(value).matches()) {
            return true;
        }
        violations.add(new FieldViolation(path, "invalid_format"));
        return false;
    }

    private static boolean oneOf(String value, Set<String> allowed, String path, List<FieldViolation> violations) {
        if (allowed.contains(value)) {
            return true;
        }
        violations.add(new FieldViolation(path, "unknown_value"));
        return false;
    }

    private static boolean positive(long value, String path, List<FieldViolation> violations) {
        if (value >= 1) {
            return true;
        }
        violations.add(new FieldViolation(path, "out_of_range"));
        return false;
    }
}
